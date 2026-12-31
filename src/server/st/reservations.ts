import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { authorize, can } from "@/lib/permissions/authorize";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import { db } from "@/lib/db";
import { reallySent } from "@/lib/mail";
import { fromDb, isISODate, toDb, type ISODate } from "@/lib/dates";
import { PAYMENT_METHODS } from "@/lib/payments/allocate";
import { allowedOps, attentionReasons, type ReservationOp, type ReservationStatusValue } from "@/lib/stays/reservation";
import type { Prisma } from "@/generated/prisma/client";
import { companyToday, nextNumber } from "../company";
import { ValidationError } from "../errors";
import { guestInput, loadPricedListing, paymentTerms, priceStay, reserveForOperator, sendStatusEmail, stayInput, tripUrl, type StayInput } from "./booking";
import { NightsTakenError } from "./calendar";
import { onStayClosed, onStayConfirmed } from "./stay-ops";
import { notifyCancelled } from "./stay-notices";
import { openTasks } from "./tasks";
import { parseDollars } from "@/lib/money";
import { dollarsToCents, isOverlapError, listParams, optText, pageSlice, reqText, yesNo } from "./common";

/** Staff side of reservations (adapted from Openfront Rental's reservations workspace, MIT). */

type Tx = Prisma.TransactionClient;

const listInclude = {
  guest: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
  listing: { select: { id: true, title: true } },
  unit: { select: { id: true, name: true } },
  property: { select: { id: true, name: true } },
  conversation: { select: { id: true, lastMessageAt: true, staffReadAt: true } },
  agreements: { where: { status: { not: "void" } }, select: { status: true }, take: 1 },
  deposit: { select: { status: true } },
} as const satisfies Prisma.ReservationInclude;

type ListRow = Prisma.ReservationGetPayload<{ include: typeof listInclude }>;

function shape(r: ListRow, today: ISODate) {
  const checkIn = fromDb(r.checkIn);
  const checkOut = fromDb(r.checkOut);
  const status = r.status as ReservationStatusValue;
  return {
    id: r.id,
    code: r.confirmationCode,
    status,
    source: r.source,
    checkIn,
    checkOut,
    nights: r.nights,
    adults: r.adults,
    children: r.children,
    pets: r.pets,
    totalCents: r.totalCents,
    paidCents: r.paidCents,
    balanceCents: r.totalCents - r.paidCents,
    paymentState: r.paymentState,
    paymentDueAt: r.paymentDueAt,
    guest: { ...r.guest, name: `${r.guest.firstName} ${r.guest.lastName}` },
    listing: r.listing,
    unit: r.unit,
    property: r.property,
    createdAt: r.createdAt,
    unread: !!r.conversation?.lastMessageAt && (!r.conversation.staffReadAt || r.conversation.staffReadAt < r.conversation.lastMessageAt),
    agreementStatus: r.agreements[0]?.status ?? null,
    depositStatus: r.deposit?.status ?? null,
    attention: attentionReasons({ status, checkIn, checkOut, paymentState: r.paymentState, paymentDueAt: r.paymentDueAt, totalCents: r.totalCents, agreement: r.agreements[0]?.status, deposit: r.deposit?.status }, today),
  };
}
export type ReservationRow = ReturnType<typeof shape>;

export const RESERVATION_VIEWS = ["upcoming", "attention", "requests", "in_stay", "past", "cancelled", "all"] as const;
type View = (typeof RESERVATION_VIEWS)[number];

const inView = (r: ReservationRow, v: View) =>
  v === "all"
    ? true
    : v === "upcoming"
      ? r.status === "pending" || r.status === "confirmed"
      : v === "attention"
        ? r.attention.length > 0
        : v === "requests"
          ? r.status === "pending"
          : v === "in_stay"
            ? r.status === "in_stay"
            : v === "past"
              ? r.status === "completed" || r.status === "no_show"
              : r.status === "cancelled" || r.status === "declined";

export async function reservationTable(ctx: StaffContext, sp: Record<string, string | string[] | undefined>, propertyId?: string | null) {
  authorize(ctx, "reservations.view", { propertyId });
  const p = listParams(sp, RESERVATION_VIEWS, "upcoming");
  const today = await companyToday(ctx.companyId);
  const rows = (
    await scopedDb(ctx).reservation.findMany({ where: propertyId ? { propertyId } : {}, include: listInclude, orderBy: [{ checkIn: "asc" }, { createdAt: "asc" }] })
  ).map((r) => shape(r, today));
  const q = p.q.toLowerCase();
  let matching = rows.filter((r) => inView(r, p.view) && (!q || `${r.code} ${r.guest.name} ${r.guest.email} ${r.listing.title} ${r.property.name}`.toLowerCase().includes(q)));
  if (p.view === "past" || p.view === "cancelled" || p.view === "all") matching = [...matching].reverse();
  const live = rows.filter((r) => r.status === "confirmed" || r.status === "in_stay" || r.status === "completed");
  return {
    ...p,
    today,
    page: pageSlice(matching, p.page),
    matching: matching.length,
    total: rows.length,
    counts: Object.fromEntries(RESERVATION_VIEWS.map((v) => [v, rows.filter((r) => inView(r, v)).length])) as Record<View, number>,
    stats: {
      arrivals: rows.filter((r) => r.status === "confirmed" && r.checkIn === today).length,
      departures: rows.filter((r) => (r.status === "in_stay" || r.status === "confirmed") && r.checkOut === today).length,
      inStay: rows.filter((r) => r.status === "in_stay").length,
      requests: rows.filter((r) => r.status === "pending").length,
      owedCents: live.reduce((a, r) => a + r.balanceCents, 0),
      owedCount: live.filter((r) => r.balanceCents > 0).length,
    },
  };
}

export async function getReservation(ctx: StaffContext, id: string) {
  authorize(ctx, "reservations.view");
  const r = await scopedDb(ctx).reservation.findFirst({
    where: { id },
    include: {
      ...listInclude,
      listing: { select: { id: true, title: true, checkInTime: true, checkOutTime: true } },
      lines: { orderBy: { sortOrder: "asc" } },
      payments: { orderBy: { createdAt: "asc" } },
      conversation: { select: { id: true, lastMessageAt: true, staffReadAt: true, messages: { orderBy: { createdAt: "asc" }, take: 200 } } },
    },
  });
  if (!r) throw new NotFoundError();
  const today = await companyToday(ctx.companyId);
  const status = r.status as ReservationStatusValue;
  const policy = r.cancellationPolicyId ? await scopedDb(ctx).cancellationPolicy.findFirst({ where: { id: r.cancellationPolicyId }, select: { name: true, summary: true } }) : null;
  const userIds = [...new Set([r.createdById, r.cancelledById, r.decidedById, ...r.payments.flatMap((p) => [p.recordedById, p.voidedById]), ...(r.conversation?.messages.map((m) => m.senderUserId) ?? [])].filter(Boolean) as string[])];
  const users = userIds.length ? await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [];
  const who = (id: string | null) => users.find((u) => u.id === id)?.name ?? null;
  return {
    ...shape(r, today),
    today,
    listing: r.listing,
    lines: r.lines.map((l) => ({ id: l.id, kind: l.kind, date: l.date ? fromDb(l.date) : null, description: l.description, amountCents: l.amountCents })),
    discountCents: r.discountCents,
    adjustmentCents: r.adjustmentCents,
    priceToConfirm: !!(r.bookingSnapshot as { quote?: { priceToConfirm?: boolean } } | null)?.quote?.priceToConfirm,
    lodgingCents: r.lodgingCents,
    feeCents: r.feeCents,
    taxCents: r.taxCents,
    depositCents: r.depositCents,
    paymentLinkUrl: r.paymentLinkUrl,
    releaseUnpaidAt: r.releaseUnpaidAt,
    policy,
    guestNotes: r.guestNotes,
    internalNotes: r.internalNotes,
    termsAcceptedAt: r.termsAcceptedAt,
    createdBy: who(r.createdById),
    cancelledAt: r.cancelledAt,
    cancelledBy: who(r.cancelledById),
    cancelReason: r.cancelReason,
    decidedAt: r.decidedAt,
    checkedInAt: r.checkedInAt,
    checkedOutAt: r.checkedOutAt,
    reminderSentAt: r.reminderSentAt,
    payments: r.payments.map((p) => ({ id: p.id, number: p.number, receivedOn: fromDb(p.receivedOn), amountCents: p.amountCents, method: p.method, reference: p.reference, notes: p.notes, status: p.status, recordedBy: who(p.recordedById), voidedAt: p.voidedAt, voidReason: p.voidReason })),
    conversationId: r.conversation?.id ?? null,
    messages: (r.conversation?.messages ?? []).map((m) => ({ id: m.id, direction: m.direction, body: m.body, createdAt: m.createdAt, sender: m.direction === "from_guest" ? `${r.guest.firstName} ${r.guest.lastName}` : (who(m.senderUserId) ?? "Host") })),
    ops: can(ctx, "reservations.manage") ? allowedOps({ status, checkIn: fromDb(r.checkIn), checkOut: fromDb(r.checkOut) }, today) : [],
    tripUrl: tripUrl(r.id),
    agreements: await scopedDb(ctx).stayAgreement.findMany({ where: { reservationId: r.id }, orderBy: { version: "desc" }, select: { id: true, version: true, status: true, signerName: true, signedAt: true, createdAt: true, voidReason: true } }),
    deposit: await scopedDb(ctx).securityDeposit.findFirst({ where: { reservationId: r.id } }).then((d) => d && { ...d, receivedOn: d.receivedOn ? fromDb(d.receivedOn) : null, settledOn: d.settledOn ? fromDb(d.settledOn) : null }),
    tasks: can(ctx, "tasks.view") ? await openTasks(ctx, { reservationId: r.id }) : null,
  };
}
export type ReservationDetail = Awaited<ReturnType<typeof getReservation>>;

// ───────────────────────── New reservation (staff) ─────────────────────────

export async function reservationFormDeps(ctx: StaffContext) {
  authorize(ctx, "reservations.manage");
  const listings = await scopedDb(ctx).listing.findMany({
    where: { deletedAt: null, status: { in: ["published", "paused", "draft"] } },
    select: { id: true, title: true, status: true, property: { select: { name: true } }, unit: { select: { name: true, capacity: true } } },
    orderBy: [{ property: { name: "asc" } }, { title: "asc" }],
  });
  return { listings: listings.map((l) => ({ id: l.id, label: `${l.title} · ${l.property.name}`, status: l.status, capacity: l.unit.capacity ?? 1 })), today: await companyToday(ctx.companyId) };
}

const operatorStay = stayInput.and(z.object({ listingId: z.string().min(1, "Choose a listing.").max(50) }));

async function scopedListing(ctx: StaffContext, listingId: string) {
  const ok = await scopedDb(ctx).listing.findFirst({ where: { id: listingId, deletedAt: null, status: { not: "archived" } }, select: { id: true, propertyId: true } });
  if (!ok) throw new ValidationError("Choose a listing.", "listingId");
  authorize(ctx, "reservations.manage", { propertyId: ok.propertyId });
  const l = await loadPricedListing(db, { id: ok.id });
  if (!l) throw new ValidationError("Choose a listing.", "listingId");
  return l;
}

/** Live price for the staff booking form. Says when the nights are taken. */
export async function operatorQuote(ctx: StaffContext, input: unknown) {
  const d = operatorStay.parse(input);
  const stay = d as StayInput;
  const l = await scopedListing(ctx, d.listingId);
  const today = await companyToday(ctx.companyId);
  if (stay.checkIn < today) throw new ValidationError("Check-in can't be in the past.", "checkIn");
  const priced = priceStay(l, stay);
  const free = !(await db.calendarBlock.findFirst({ where: { unitId: l.unitId, status: "active", startDate: { lt: toDb(stay.checkOut) }, endDate: { gt: toDb(stay.checkIn) } }, select: { id: true } }));
  return { quote: priced.quote, free };
}

export const operatorReservationInput = z
  .object({
    listingId: z.string(),
    checkIn: z.string(),
    checkOut: z.string(),
    adults: z.union([z.string(), z.number()]),
    children: z.union([z.string(), z.number()]).optional(),
    pets: z.union([z.string(), z.number()]).optional(),
    guestNotes: optText(2000),
    internalNotes: optText(2000),
    sendEmail: yesNo,
  })
  .and(guestInput);

export async function createReservation(ctx: StaffContext, input: z.input<typeof operatorReservationInput>, ip?: string) {
  const all = operatorReservationInput.parse(input);
  const d = operatorStay.parse({ listingId: all.listingId, checkIn: all.checkIn, checkOut: all.checkOut, adults: all.adults, children: all.children, pets: all.pets });
  const stay = d as StayInput;
  const l = await scopedListing(ctx, d.listingId);
  const today = await companyToday(ctx.companyId);
  if (stay.checkIn < today) throw new ValidationError("Check-in can't be in the past.", "checkIn");
  try {
    return await reserveForOperator(
      { listing: l, stay, guest: { new: { firstName: all.firstName, lastName: all.lastName, email: all.email, phone: all.phone } }, guestNotes: all.guestNotes, internalNotes: all.internalNotes, createdById: ctx.userId, today, sendEmail: all.sendEmail },
      ip,
    );
  } catch (e) {
    if (isOverlapError(e) && !(e instanceof NightsTakenError)) throw new NightsTakenError();
    throw e;
  }
}

// ───────────────────────── Status changes ─────────────────────────

async function releaseNights(tx: Tx, reservationId: string, userId: string) {
  await tx.calendarBlock.updateMany({ where: { reservationId, status: "active" }, data: { status: "released", releasedAt: new Date(), releasedById: userId } });
}

export const opInput = z.object({
  op: z.enum(["approve", "decline", "check_in", "check_out", "no_show", "cancel"]),
  reason: optText(500),
  notifyGuest: yesNo,
  /** D-085: accepting a request can set the total (e.g. when the price was "to be confirmed"). */
  total: z
    .union([z.string(), z.number()])
    .optional()
    .nullable()
    .transform((v, c) => {
      if (v == null || String(v).trim() === "") return null; // blank: keep the quoted price
      const cents = parseDollars(v);
      if (cents === null || cents < 0) {
        c.addIssue({ code: "custom", message: "Enter an amount of $0 or more.", path: [] });
        return z.NEVER;
      }
      return cents;
    }),
});

export async function changeReservation(ctx: StaffContext, id: string, input: z.input<typeof opInput>, ip?: string) {
  const d = opInput.parse(input);
  const r = await scopedDb(ctx).reservation.findFirst({ where: { id }, select: { id: true, propertyId: true, status: true, checkIn: true, checkOut: true, confirmationCode: true, totalCents: true, bookingSnapshot: true } });
  if (!r) throw new NotFoundError();
  authorize(ctx, "reservations.manage", { propertyId: r.propertyId });
  const toConfirm = !!(r.bookingSnapshot as { quote?: { priceToConfirm?: boolean } } | null)?.quote?.priceToConfirm;
  const newTotal = d.op === "approve" && d.total !== null && d.total !== r.totalCents ? d.total : null;
  if (d.op === "approve" && toConfirm && (d.total === null || d.total <= 0)) throw new ValidationError("This request's price was “to be confirmed”. Enter the total you're charging.", "total");
  const today = await companyToday(ctx.companyId);
  const status = r.status as ReservationStatusValue;
  if (!allowedOps({ status, checkIn: fromDb(r.checkIn), checkOut: fromDb(r.checkOut) }, today).includes(d.op as ReservationOp)) throw new ValidationError("That can't be done to this reservation now. Reload the page.");
  if (d.op === "cancel" && !d.reason) throw new ValidationError("Say why it's cancelled (the guest sees this).", "reason");
  const now = new Date();
  const terms = d.op === "approve" ? paymentTerms(await db.listing.findFirstOrThrow({ where: { reservations: { some: { id } } }, select: { paymentDueHours: true, releaseUnpaidDays: true } }), now) : null;
  const data: Prisma.ReservationUpdateInput = {
    approve: { status: "confirmed" as const, decidedAt: now, decidedById: ctx.userId, ...terms, ...(newTotal !== null ? { totalCents: newTotal, adjustmentCents: { increment: newTotal - r.totalCents } } : {}) },
    decline: { status: "declined" as const, decidedAt: now, decidedById: ctx.userId, cancelReason: d.reason },
    check_in: { status: "in_stay" as const, checkedInAt: now },
    check_out: { status: "completed" as const, checkedOutAt: now },
    no_show: { status: "no_show" as const, cancelledAt: now, cancelledById: ctx.userId, cancelReason: d.reason },
    cancel: { status: "cancelled" as const, cancelledAt: now, cancelledById: ctx.userId, cancelReason: d.reason },
  }[d.op];
  await db.$transaction(async (tx) => {
    // Status moves only from what we read (no lost updates if two people click at once).
    const moved = await tx.reservation.updateMany({ where: { id, status }, data: data as Prisma.ReservationUpdateManyMutationInput });
    if (moved.count !== 1) throw new ValidationError("Someone else just changed this reservation. Reload the page.");
    // Money lines are append-only: a new price is one more line for the difference.
    if (newTotal !== null) await tx.reservationLine.create({ data: { reservationId: id, kind: "adjustment", description: toConfirm ? "Price confirmed by host" : "Price set by host", amountCents: newTotal - r.totalCents, sortOrder: 900 } });
    if (d.op === "decline" || d.op === "cancel" || d.op === "no_show") {
      await releaseNights(tx, id, ctx.userId);
      await onStayClosed(tx, id, d.op === "decline" ? "declined" : d.op === "cancel" ? "cancelled" : "no_show", ctx.userId);
    }
    if (d.op === "approve") await onStayConfirmed(tx, id, ctx.userId);
    await audit({ action: `reservation.${d.op}`, actorId: ctx.userId, companyId: ctx.companyId, targetType: "Reservation", targetId: id, propertyId: r.propertyId, meta: { code: r.confirmationCode, from: status, reason: d.reason, ...(newTotal !== null ? { totalCents: newTotal, wasCents: r.totalCents } : {}) }, ip }, tx);
  });
  const email = d.op === "approve" ? "approved" : d.op === "decline" ? "declined" : d.op === "cancel" && d.notifyGuest ? "cancelled" : null;
  const emailed = email ? reallySent(await sendStatusEmail(id, email).catch(() => false)) : null;
  if (d.op === "cancel") await notifyCancelled(id, `Cancelled by ${ctx.name}. Reason: ${d.reason}`, ctx.userId);
  return { emailed };
}

export async function updateReservationNotes(ctx: StaffContext, id: string, input: unknown, ip?: string) {
  const d = z.object({ internalNotes: optText(2000) }).parse(input);
  const r = await scopedDb(ctx).reservation.findFirst({ where: { id }, select: { propertyId: true } });
  if (!r) throw new NotFoundError();
  authorize(ctx, "reservations.manage", { propertyId: r.propertyId });
  await scopedDb(ctx).reservation.update({ where: { id }, data: { internalNotes: d.internalNotes } });
  await audit({ action: "reservation.notes", actorId: ctx.userId, companyId: ctx.companyId, targetType: "Reservation", targetId: id, propertyId: r.propertyId, ip });
}

// ───────────────────────── Payments (recorded by staff) ─────────────────────────

export const stayPaymentInput = z.object({
  amount: dollarsToCents({ required: true, label: "the amount" }),
  receivedOn: z.string().refine(isISODate, "Pick the date it was received."),
  method: z.enum(PAYMENT_METHODS, { message: "Choose how it was paid." }),
  reference: optText(100),
  notes: optText(500),
});

/** Lock the reservation row and set paidCents/paymentState from received payments (the DB checks the state matches). */
async function refreshPaid(tx: Tx, reservationId: string) {
  const sum = await tx.stayPayment.aggregate({ where: { reservationId, status: "received" }, _sum: { amountCents: true } });
  const r = await tx.reservation.findUniqueOrThrow({ where: { id: reservationId }, select: { totalCents: true } });
  const paid = sum._sum.amountCents ?? 0;
  if (paid > r.totalCents) throw new ValidationError("That's more than this stay costs.", "amount");
  await tx.reservation.update({ where: { id: reservationId }, data: { paidCents: paid, paymentState: paid === 0 ? "unpaid" : paid >= r.totalCents ? "paid" : "partial" } });
}

export async function recordStayPayment(ctx: StaffContext, reservationId: string, input: z.input<typeof stayPaymentInput>, ip?: string) {
  const d = stayPaymentInput.parse(input);
  const r = await scopedDb(ctx).reservation.findFirst({ where: { id: reservationId }, select: { id: true, propertyId: true, status: true, totalCents: true, paidCents: true, confirmationCode: true } });
  if (!r) throw new NotFoundError();
  authorize(ctx, "st.payments.manage", { propertyId: r.propertyId });
  const today = await companyToday(ctx.companyId);
  if (d.receivedOn > today) throw new ValidationError("The date can't be in the future.", "receivedOn");
  if (d.amount <= 0) throw new ValidationError("Enter an amount above $0.", "amount");
  if (r.status === "pending" || r.status === "declined") throw new ValidationError("Accept the request before recording a payment.");
  if (d.amount > r.totalCents - r.paidCents) throw new ValidationError(`At most ${((r.totalCents - r.paidCents) / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })} is still owed.`, "amount");
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Reservation" WHERE id = ${reservationId} FOR UPDATE`;
    const number = await nextNumber(tx, ctx.companyId, "receipt", Number(d.receivedOn.slice(0, 4)));
    const p = await tx.stayPayment.create({
      data: { companyId: ctx.companyId, propertyId: r.propertyId, reservationId, number, receivedOn: toDb(d.receivedOn as ISODate), amountCents: d.amount, method: d.method, reference: d.reference, notes: d.notes, recordedById: ctx.userId },
      select: { id: true },
    });
    await refreshPaid(tx, reservationId);
    await audit({ action: "stay_payment.record", actorId: ctx.userId, companyId: ctx.companyId, targetType: "StayPayment", targetId: p.id, propertyId: r.propertyId, meta: { number, amountCents: d.amount, method: d.method, code: r.confirmationCode }, ip }, tx);
    return p;
  });
}

export async function voidStayPayment(ctx: StaffContext, paymentId: string, input: unknown, ip?: string) {
  const d = z.object({ reason: reqText(300, "Say why it's voided.") }).parse(input);
  const p = await scopedDb(ctx).stayPayment.findFirst({ where: { id: paymentId }, select: { id: true, propertyId: true, reservationId: true, status: true, number: true } });
  if (!p) throw new NotFoundError();
  authorize(ctx, "st.payments.manage", { propertyId: p.propertyId });
  if (p.status !== "received") throw new ValidationError("This payment is already void.");
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Reservation" WHERE id = ${p.reservationId} FOR UPDATE`;
    const moved = await tx.stayPayment.updateMany({ where: { id: p.id, status: "received" }, data: { status: "void", voidedAt: new Date(), voidedById: ctx.userId, voidReason: d.reason } });
    if (moved.count !== 1) throw new ValidationError("This payment is already void.");
    await refreshPaid(tx, p.reservationId);
    await audit({ action: "stay_payment.void", actorId: ctx.userId, companyId: ctx.companyId, targetType: "StayPayment", targetId: p.id, propertyId: p.propertyId, meta: { number: p.number, reason: d.reason }, ip }, tx);
  });
}


/**
 * Keep an unpaid stay's hold (D-083): clears its release time, so the unpaid-release job
 * (releaseUnpaidStays) no longer cancels it. There is no way to set it back: cancel and rebook.
 */
export async function keepReservationHold(ctx: StaffContext, id: string, ip?: string) {
  const r = await scopedDb(ctx).reservation.findFirst({ where: { id }, select: { id: true, propertyId: true, status: true, releaseUnpaidAt: true, confirmationCode: true } });
  if (!r) throw new NotFoundError();
  authorize(ctx, "st.payments.manage", { propertyId: r.propertyId });
  if (r.status !== "confirmed") throw new ValidationError("Only a confirmed stay waiting for payment can be kept.");
  if (!r.releaseUnpaidAt) throw new ValidationError("This stay isn't set to be released automatically.");
  // Conditional write: a release or payment a moment ago wins.
  const kept = await db.reservation.updateMany({ where: { id: r.id, status: "confirmed", releaseUnpaidAt: { not: null } }, data: { releaseUnpaidAt: null } });
  if (kept.count !== 1) throw new ValidationError("This stay changed a moment ago. Reload the page.");
  await audit({ action: "reservation.keep_hold", actorId: ctx.userId, companyId: ctx.companyId, targetType: "Reservation", targetId: r.id, propertyId: r.propertyId, meta: { code: r.confirmationCode, releaseUnpaidAt: r.releaseUnpaidAt.toISOString() }, ip });
}

