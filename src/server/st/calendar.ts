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
 * Refuse if an active block (other than `exceptId`) shares a night with [start, end), naming it:
 * staff see which stay or lease is in the way (guests get a generic message, see stay/site.ts).
 */
async function refuseClash(tx: Tx, unitId: string, start: ISODate, end: ISODate, field: string, exceptId?: string) {
  const clash = await tx.calendarBlock.findFirst({
    where: { unitId, status: "active", startDate: { lt: toDb(end) }, endDate: { gt: toDb(start) }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    orderBy: { startDate: "asc" },
    select: { reason: true, startDate: true, endDate: true, reservation: { select: { confirmationCode: true } }, lease: { select: { reference: true } } },
  });
  if (!clash) return;
  const what =
    clash.reason === "reservation"
      ? `a guest stay${clash.reservation ? ` (${clash.reservation.confirmationCode})` : ""}`
      : clash.reason === "lease"
        ? `lease ${clash.lease?.reference ?? ""}`.trim()
        : clash.reason === "quote_hold"
          ? "a guest checking out"
          : "a hold";
  throw new NightsTakenError(`Those dates overlap ${what}, ${formatRange(fromDb(clash.startDate), addDays(fromDb(clash.endDate), -1))}. Pick other dates.`, field);
}

/**
 * Hold nights on a unit inside a transaction. Locks the unit row first so holds on one
 * unit queue up; the exclusion constraint is the final guard. Throws NightsTakenError.
 */
export async function holdNights(
  tx: Tx,
  h: { companyId: string; propertyId: string; unitId: string; listingId?: string | null; startDate: ISODate; endDate: ISODate; reason: BlockReason; source?: "direct" | "operator"; reservationId?: string | null; leaseId?: string | null; notes?: string | null; createdById?: string | null },
  field = "startDate",
) {
  await tx.$queryRaw`SELECT id FROM "Unit" WHERE id = ${h.unitId} FOR UPDATE`;
  await refuseClash(tx, h.unitId, h.startDate, h.endDate, field);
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

/** Change an active block's dates (e.g. a lease's end date moved), with the same checks as holdNights. */
export async function moveNights(tx: Tx, b: { id: string; unitId: string }, startDate: ISODate, endDate: ISODate, field = "endDate") {
  await tx.$queryRaw`SELECT id FROM "Unit" WHERE id = ${b.unitId} FOR UPDATE`;
  await refuseClash(tx, b.unitId, startDate, endDate, field, b.id);
  try {
    await tx.calendarBlock.update({ where: { id: b.id }, data: { startDate: toDb(startDate), endDate: toDb(endDate) } });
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
    where: { id: d.unitId, deletedAt: null, kind: { in: ["short_term", "both"] } },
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
  if (b.reason === "lease") throw new ValidationError("These nights belong to a lease. Change its end date or record the move-out to free them.");
  if (b.status !== "active") throw new ValidationError("These nights are already open.");
  await scopedDb(ctx).calendarBlock.update({ where: { id }, data: { status: "released", releasedAt: new Date(), releasedById: ctx.userId } });
  await audit({ action: "calendar.release", actorId: ctx.userId, companyId: ctx.companyId, targetType: "calendar_block", targetId: id, propertyId: b.propertyId, meta: { startDate: fromDb(b.startDate), endDate: fromDb(b.endDate) }, ip });
}

// ───────────────────────── Month view ─────────────────────────

/** Nights the owner took off the market: not available, so not counted in occupancy. */
const CLOSED = ["owner_block", "maintenance"] as const;
const isClosed = (r: BlockReason) => (CLOSED as readonly BlockReason[]).includes(r);

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export async function calendarMonth(ctx: StaffContext, requested: string | undefined, propertyId?: string | null) {
  authorize(ctx, "calendar.view", { propertyId });
  const today = await companyToday(ctx.companyId);
  const invalid = requested && !MONTH.test(requested) ? requested : null;
  const month = requested && MONTH.test(requested) ? requested : today.slice(0, 7);
  const start = `${month}-01`;
  const end = addMonths(start, 1);
  const days = nightsBetween(start, end);
  const where = { deletedAt: null, kind: { in: ["short_term" as const, "both" as const] }, ...(propertyId ? { propertyId } : {}) };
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
    select: {
      id: true,
      unitId: true,
      reason: true,
      startDate: true,
      endDate: true,
      notes: true,
      reservationId: true,
      leaseId: true,
      source: true,
      reservation: { select: { confirmationCode: true, status: true, guest: { select: { firstName: true, lastName: true } } } },
      lease: { select: { reference: true, primaryTenant: { select: { firstName: true, lastName: true } } } },
    },
  });
  const holds = await scopedDb(ctx).calendarBlock.findMany({
    where: { status: "active", reason: { in: ["owner_block", "preparation", "maintenance"] }, unitId: { in: units.map((u) => u.id) }, endDate: { gt: toDb(today) } },
    orderBy: { startDate: "asc" },
    take: 100,
    select: { id: true, unitId: true, reason: true, startDate: true, endDate: true, notes: true },
  });
  // Occupancy is for the whole calendar year of the month shown (D-082): guest and lease nights
  // booked in that year ÷ nights available, which is every unit's nights less the ones closed by
  // an owner block or maintenance (the same rule as Reports).
  const year = month.slice(0, 4);
  const yearStart = `${year}-01-01`;
  const yearEnd = `${Number(year) + 1}-01-01`;
  const yearDays = nightsBetween(yearStart, yearEnd);
  const yearBlocks = await scopedDb(ctx).calendarBlock.findMany({
    where: { status: "active", reason: { in: ["reservation", "lease", ...CLOSED] }, unitId: { in: units.map((u) => u.id) }, startDate: { lt: toDb(yearEnd) }, endDate: { gt: toDb(yearStart) } },
    select: { reason: true, startDate: true, endDate: true },
  });
  const inYear = (b: { startDate: Date; endDate: Date }) => {
    const s = fromDb(b.startDate) < yearStart ? yearStart : fromDb(b.startDate);
    const e = fromDb(b.endDate) > yearEnd ? yearEnd : fromDb(b.endDate);
    return nightsBetween(s, e);
  };
  const yearGuest = yearBlocks.filter((b) => b.reason === "reservation").reduce((a, b) => a + inYear(b), 0);
  const yearLeased = yearBlocks.filter((b) => b.reason === "lease").reduce((a, b) => a + inYear(b), 0);
  const yearClosed = yearBlocks.filter((b) => isClosed(b.reason)).reduce((a, b) => a + inYear(b), 0);
  const yearAvailable = units.length * yearDays - yearClosed;
  const shaped = blocks.map((b) => ({ ...b, startDate: fromDb(b.startDate), endDate: fromDb(b.endDate) }));
  const bookedNights = (unitId: string) =>
    shaped
      .filter((b) => b.unitId === unitId && (b.reason === "reservation" || b.reason === "lease"))
      .reduce((a, b) => a + nightsBetween(b.startDate < start ? start : b.startDate, b.endDate > end ? end : b.endDate), 0);
  const closedNights = (unitId: string) =>
    shaped
      .filter((b) => b.unitId === unitId && isClosed(b.reason))
      .reduce((a, b) => a + nightsBetween(b.startDate < start ? start : b.startDate, b.endDate > end ? end : b.endDate), 0);
  const rows = units.map((u) => ({ ...u, listing: u.listings[0] ?? null, booked: bookedNights(u.id), available: days - closedNights(u.id) }));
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
      year,
      occupancy: yearAvailable > 0 ? Math.round(((yearGuest + yearLeased) / yearAvailable) * 100) : 0,
      yearBooked: yearGuest + yearLeased,
      yearLeased,
      yearAvailable,
      yearClosed,
      bookedNights: booked,
      holdsThisMonth: shaped.filter((b) => b.reason !== "reservation" && b.reason !== "quote_hold" && b.reason !== "lease").length,
    },
    canManage: can(ctx, "calendar.manage"),
    canLeases: can(ctx, "leases.view"),
  };
}

export type CalendarMonth = Awaited<ReturnType<typeof calendarMonth>>;
