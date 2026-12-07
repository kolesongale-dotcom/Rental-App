import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { authorize, can } from "@/lib/permissions/authorize";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import { db } from "@/lib/db";
import { addDays, addMonths, formatRange, fromDb, isISODate, toDb, type ISODate } from "@/lib/dates";
import { nightsBetween, MAX_STAY_NIGHTS } from "@/lib/stays/pricing";
import type { BlockReason, Prisma } from "@/generated/prisma/client";
import { companyToday } from "../company";
import { ValidationError } from "../errors";
import { isOverlapError, optText } from "./common";

/**
 * The short-term calendar (adapted from Openfront Rental's host calendar, MIT). Every
 * stay and hold is a CalendarBlock covering [startDate, endDate). Postgres refuses two
 * active blocks on one unit that share a night (exclusion constraint), so two people
 * holding the same nights at the same moment can never both succeed (D-062).
 */

type Tx = Prisma.TransactionClient;

export class NightsTakenError extends ValidationError {
  constructor(message = "Those nights were just taken. Pick other dates.", field = "form") {
    super(message, field);
  }
}

/**
 * Hold nights on a unit inside a transaction. Locks the unit row first so holds on one
 * unit queue up; the exclusion constraint is the final guard. Throws NightsTakenError.
 */
export async function holdNights(
  tx: Tx,
  h: { companyId: string; propertyId: string; unitId: string; listingId?: string | null; startDate: ISODate; endDate: ISODate; reason: BlockReason; source?: "direct" | "operator"; reservationId?: string | null; notes?: string | null; createdById?: string | null },
) {
  await tx.$queryRaw`SELECT id FROM "Unit" WHERE id = ${h.unitId} FOR UPDATE`;
  const clash = await tx.calendarBlock.findFirst({
    where: { unitId: h.unitId, status: "active", startDate: { lt: toDb(h.endDate) }, endDate: { gt: toDb(h.startDate) } },
    select: { reason: true, startDate: true, endDate: true },
  });
  if (clash) {
    const what = clash.reason === "reservation" ? "a reservation" : "a hold";
    throw new NightsTakenError(`Those nights overlap ${what} (${formatRange(fromDb(clash.startDate), addDays(fromDb(clash.endDate), -1))}). Pick other dates.`, "startDate");
  }
  try {
    // The exclusion constraint is the last word (e.g. a writer that skipped the lock).
    return await tx.calendarBlock.create({
      data: { ...h, startDate: toDb(h.startDate), endDate: toDb(h.endDate), source: h.source ?? "operator" },
      select: { id: true },
    });
  } catch (e) {
    if (isOverlapError(e)) throw new NightsTakenError();
    throw e;
  }
}

export const blockInput = z
  .object({
    unitId: z.string().min(1, "Choose a unit.").max(50),
    startDate: z.string().refine(isISODate, "Pick the first night."),
    endDate: z.string().refine(isISODate, "Pick the day it opens again."),
    reason: z.enum(["owner_block", "preparation", "maintenance"]),
    notes: optText(500),
  })
  .strict()
  .superRefine((v, c) => {
    if (isISODate(v.startDate) && isISODate(v.endDate)) {
      const n = nightsBetween(v.startDate, v.endDate);
      if (n <= 0) c.addIssue({ code: "custom", path: ["endDate"], message: "It must open again after the first night." });
      else if (n > MAX_STAY_NIGHTS) c.addIssue({ code: "custom", path: ["endDate"], message: `Hold at most ${MAX_STAY_NIGHTS} nights at a time.` });
    }
  });

export async function createBlock(ctx: StaffContext, input: z.input<typeof blockInput>, ip?: string) {
  const d = blockInput.parse(input);
  const unit = await scopedDb(ctx).unit.findFirst({
    where: { id: d.unitId, deletedAt: null, kind: "short_term" },
    select: { id: true, propertyId: true, listings: { where: { deletedAt: null, status: { not: "archived" } }, select: { id: true }, take: 1 } },
  });
  if (!unit) throw new ValidationError("Choose a unit.", "unitId");
  authorize(ctx, "calendar.manage", { propertyId: unit.propertyId });
  const today = await companyToday(ctx.companyId);
  if (d.startDate < today) throw new ValidationError("The first night can't be in the past.", "startDate");
  try {
    const b = await db.$transaction((tx) =>
      holdNights(tx, { companyId: ctx.companyId, propertyId: unit.propertyId, unitId: unit.id, listingId: unit.listings[0]?.id ?? null, startDate: d.startDate, endDate: d.endDate, reason: d.reason, notes: d.notes, createdById: ctx.userId }),
    );
    await audit({ action: "calendar.block", actorId: ctx.userId, companyId: ctx.companyId, targetType: "calendar_block", targetId: b.id, propertyId: unit.propertyId, meta: { unitId: unit.id, startDate: d.startDate, endDate: d.endDate, reason: d.reason }, ip });
    return b;
  } catch (e) {
    if (isOverlapError(e) && !(e instanceof NightsTakenError)) throw new NightsTakenError();
    throw e;
  }
}

/** Release a hold. Reservation nights are released by changing the reservation, not here. */
export async function releaseBlock(ctx: StaffContext, id: string, ip?: string) {
  const b = await scopedDb(ctx).calendarBlock.findFirst({ where: { id }, select: { id: true, propertyId: true, reason: true, status: true, startDate: true, endDate: true } });
  if (!b) throw new NotFoundError();
  authorize(ctx, "calendar.manage", { propertyId: b.propertyId });
  if (b.reason === "reservation" || b.reason === "quote_hold") throw new ValidationError("Change the reservation to free these nights.");
  if (b.status !== "active") throw new ValidationError("These nights are already open.");
  await scopedDb(ctx).calendarBlock.update({ where: { id }, data: { status: "released", releasedAt: new Date(), releasedById: ctx.userId } });
  await audit({ action: "calendar.release", actorId: ctx.userId, companyId: ctx.companyId, targetType: "calendar_block", targetId: id, propertyId: b.propertyId, meta: { startDate: fromDb(b.startDate), endDate: fromDb(b.endDate) }, ip });
}

// ───────────────────────── Month view ─────────────────────────

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export async function calendarMonth(ctx: StaffContext, requested: string | undefined, propertyId?: string | null) {
  authorize(ctx, "calendar.view", { propertyId });
  const today = await companyToday(ctx.companyId);
  const invalid = requested && !MONTH.test(requested) ? requested : null;
  const month = requested && MONTH.test(requested) ? requested : today.slice(0, 7);
  const start = `${month}-01`;
  const end = addMonths(start, 1);
  const days = nightsBetween(start, end);
  const where = { deletedAt: null, kind: "short_term" as const, ...(propertyId ? { propertyId } : {}) };
  const units = await scopedDb(ctx).unit.findMany({
    where,
    select: {
      id: true,
      name: true,
      capacity: true,
      property: { select: { id: true, name: true, city: true, state: true } },
      listings: { where: { deletedAt: null, status: { not: "archived" } }, select: { id: true, title: true, status: true }, take: 1 },
    },
    orderBy: [{ property: { name: "asc" } }, { name: "asc" }],
  });
  const blocks = await scopedDb(ctx).calendarBlock.findMany({
    where: { status: "active", unitId: { in: units.map((u) => u.id) }, startDate: { lt: toDb(end) }, endDate: { gt: toDb(start) } },
    orderBy: { startDate: "asc" },
    select: { id: true, unitId: true, reason: true, startDate: true, endDate: true, notes: true, reservationId: true, source: true, reservation: { select: { confirmationCode: true, status: true, guest: { select: { firstName: true, lastName: true } } } } },
  });
  const holds = await scopedDb(ctx).calendarBlock.findMany({
    where: { status: "active", reason: { in: ["owner_block", "preparation", "maintenance"] }, unitId: { in: units.map((u) => u.id) }, endDate: { gt: toDb(today) } },
    orderBy: { startDate: "asc" },
    take: 100,
    select: { id: true, unitId: true, reason: true, startDate: true, endDate: true, notes: true },
  });
  const shaped = blocks.map((b) => ({ ...b, startDate: fromDb(b.startDate), endDate: fromDb(b.endDate) }));
  const bookedNights = (unitId: string) =>
    shaped
      .filter((b) => b.unitId === unitId && b.reason === "reservation")
      .reduce((a, b) => a + nightsBetween(b.startDate < start ? start : b.startDate, b.endDate > end ? end : b.endDate), 0);
  const rows = units.map((u) => ({ ...u, listing: u.listings[0] ?? null, booked: bookedNights(u.id) }));
  const booked = rows.reduce((a, r) => a + r.booked, 0);
  return {
    month,
    invalid,
    start,
    end,
    days,
    today,
    rows,
    blocks: shaped,
    holds: holds.map((h) => ({ ...h, startDate: fromDb(h.startDate), endDate: fromDb(h.endDate), unit: units.find((u) => u.id === h.unitId)! })),
    stats: {
      units: rows.length,
      live: rows.filter((r) => r.listing?.status === "published").length,
      occupancy: rows.length ? Math.round((booked / (rows.length * days)) * 100) : 0,
      bookedNights: booked,
      holdsThisMonth: shaped.filter((b) => b.reason !== "reservation" && b.reason !== "quote_hold").length,
    },
    canManage: can(ctx, "calendar.manage"),
  };
}

export type CalendarMonth = Awaited<ReturnType<typeof calendarMonth>>;
