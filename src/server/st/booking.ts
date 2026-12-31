import "server-only";
import { createHmac, randomInt, randomUUID } from "node:crypto";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { hashToken, newToken } from "@/lib/auth/tokens";
import { reallySent, sendMail } from "@/lib/mail";
import { stayEmail } from "@/lib/mail/templates";
import { addDays, formatISODate, formatRange, fromDb, isISODate, toDb, type ISODate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { timeText } from "@/lib/stays/listing";
import { changeoverProblem, priceNights, type ChangeoverRule } from "@/lib/stays/range-pricing";
import { MAX_STAY_NIGHTS, nightsBetween, PricingError, quoteStay, type Quote as PriceQuote } from "@/lib/stays/pricing";
import type { Prisma } from "@/generated/prisma/client";
import { companyToday } from "../company";
import { ValidationError } from "../errors";
import { usPhone } from "../lt/tenants";
import { holdNights } from "./calendar";
import { onStayClosed, onStayConfirmed, sweepStayOps } from "./stay-ops";
import { optText, wholeNumber } from "./common";
import { notifyCancelled } from "./stay-notices";
import { notifyStaff } from "../notify-staff";
import { hasPaymentPage, paymentPageUrl } from "../payment-page";

/**
 * Quotes and reservations, shared by staff bookings and the guest site. Adapted from
 * Openfront Rental's quoteStay / createStayReservation (MIT), simplified:
 *  - a quote is a priced offer reached by a private token; it holds no nights;
 *  - reserving locks the unit, holds the nights (D-062), writes the reservation, its
 *    append-only lines and a message thread, and consumes the quote, all in one transaction;
 *  - the app takes no payments (D-020): the guest gets the listing's payment link and a due time.
 */

type Tx = Prisma.TransactionClient;
type Client = Tx | typeof db;

export const QUOTE_MINUTES = 30;
/** A double-clicked Reserve (same quote, same email) within this window returns the same trip. */
const REPLAY_MINUTES = 15;

// ───────────────────────── Pricing for one listing (any client) ─────────────────────────

const pricingInclude = {
  unit: { select: { id: true, name: true, capacity: true } },
  property: { select: { id: true, name: true, address1: true, city: true, state: true, zip: true } },
  stayPrices: { orderBy: { startDate: "asc" }, select: { startDate: true, endDate: true, totalCents: true } },
  fees: { where: { isActive: true } },
  taxRules: { where: { isActive: true } },
} as const satisfies Prisma.ListingInclude;

export type PricedListing = Prisma.ListingGetPayload<{ include: typeof pricingInclude }>;

/** When payment is due, and when an unpaid stay loses its hold (D-074). Requests get fresh terms when accepted. */
export function paymentTerms(l: { paymentDueHours: number; releaseUnpaidDays: number | null }, from: Date) {
  const paymentDueAt = new Date(from.getTime() + l.paymentDueHours * 3_600_000);
  return { paymentDueAt, releaseUnpaidAt: l.releaseUnpaidDays ? new Date(paymentDueAt.getTime() + l.releaseUnpaidDays * 86_400_000) : null };
}

export async function loadPricedListing(client: Client, where: Prisma.ListingWhereInput): Promise<PricedListing | null> {
  return client.listing.findFirst({ where: { ...where, deletedAt: null }, include: pricingInclude });
}

/** Price a stay with today's rules. Throws ValidationError with a guest-friendly message. */
export type Priced = { quote: PriceQuote; ratePlanId: string | null; cancellationPolicyId: string | null };

export function priceStay(l: PricedListing, stay: { checkIn: ISODate; checkOut: ISODate; adults: number; children: number; pets: number }): Priced {
  try {
    const set = priceNights({
      checkIn: stay.checkIn,
      checkOut: stay.checkOut,
      ranges: l.stayPrices.map((r) => ({ startDate: fromDb(r.startDate), endDate: fromDb(r.endDate), totalCents: r.totalCents })),
      nightlyCents: l.baseNightlyCents,
      monthlyCents: l.monthlyCents,
    });
    const quote = quoteStay({
      checkIn: stay.checkIn,
      checkOut: stay.checkOut,
      guests: stay.adults + stay.children,
      pets: stay.pets,
      baseNightlyCents: l.baseNightlyCents,
      maxGuests: l.unit.capacity ?? 1,
      securityDepositCents: depositFor(l, stay),
      fees: l.fees,
      taxes: l.taxRules,
      presetNights: set?.nights ?? [],
      priceToConfirm: !set,
      approx: set?.approx,
    });
    return { quote, ratePlanId: null, cancellationPolicyId: l.cancellationPolicyId };
  } catch (e) {
    if (e instanceof PricingError) throw new ValidationError(e.message);
    throw e;
  }
}

/** The refundable deposit for a stay: with pets, or under a week, when those are set (D-085). */
export function depositFor(l: { securityDepositCents: number; petDepositCents: number | null; shortStayDepositCents: number | null }, stay: { checkIn: ISODate; checkOut: ISODate; pets: number }) {
  if (stay.pets > 0 && l.petDepositCents != null) return l.petDepositCents;
  if (nightsBetween(stay.checkIn, stay.checkOut) < 7 && l.shortStayDepositCents != null) return l.shortStayDepositCents;
  return l.securityDepositCents;
}

// ───────────────────────── Stay input and date rules ─────────────────────────

export const stayInput = z
  .object({
    checkIn: z.string().refine(isISODate, "Pick a check-in date."),
    checkOut: z.string().refine(isISODate, "Pick a check-out date."),
    adults: wholeNumber(1, 30, "the number of adults"),
    children: wholeNumber(0, 30, "the number of children").default(0),
    pets: wholeNumber(0, 10, "the number of pets").default(0),
  })
  .superRefine((v, c) => {
    if (!isISODate(v.checkIn) || !isISODate(v.checkOut)) return;
    const n = nightsBetween(v.checkIn, v.checkOut);
    if (n <= 0) c.addIssue({ code: "custom", path: ["checkOut"], message: "Check-out must be after check-in." });
    else if (n > MAX_STAY_NIGHTS) c.addIssue({ code: "custom", path: ["checkOut"], message: `Stays are at most ${MAX_STAY_NIGHTS} nights.` });
  });
export type StayInput = { checkIn: ISODate; checkOut: ISODate; adults: number; children: number; pets: number };

/** Hours from now until check-in time on the check-in day (company time zone), roughly. */
function hoursUntil(checkIn: ISODate, checkInTime: string, timeZone: string, now = new Date()) {
  // Offset of the zone on that day: compare the same instant rendered in UTC and in the zone.
  const probe = new Date(`${checkIn}T12:00:00Z`);
  const local = new Date(probe.toLocaleString("en-US", { timeZone }));
  const utc = new Date(probe.toLocaleString("en-US", { timeZone: "UTC" }));
  const offsetMs = utc.getTime() - local.getTime();
  const at = new Date(`${checkIn}T${checkInTime}:00Z`).getTime() + offsetMs;
  return (at - now.getTime()) / 3_600_000;
}

/** Guest-side date rules: not in the past, enough notice, inside the booking window. Staff skip notice and window. */
export function checkStayDates(l: { advanceNoticeHours: number; bookingWindowDays: number; checkInTime: string; petsAllowed: boolean } & ChangeoverRule, stay: StayInput, today: ISODate, timeZone: string, guest: boolean) {
  if (stay.checkIn < today) throw new ValidationError("Check-in can't be in the past.", "checkIn");
  if (!guest) return;
  if (stay.pets > 0 && !l.petsAllowed) throw new ValidationError("Pets aren't allowed at this place.", "pets");
  const changeover = changeoverProblem(l, stay.checkIn, stay.checkOut);
  if (changeover) throw new ValidationError(changeover, "checkIn");
  if (stay.checkIn > addDays(today, l.bookingWindowDays)) throw new ValidationError(`Bookings open ${l.bookingWindowDays} days ahead. Pick an earlier check-in.`, "checkIn");
  if (l.advanceNoticeHours > 0 && hoursUntil(stay.checkIn, l.checkInTime, timeZone) < l.advanceNoticeHours)
    throw new ValidationError(`This place needs at least ${l.advanceNoticeHours} hours' notice before check-in.`, "checkIn");
}

/** Nights already taken on the unit (active blocks) that touch the stay. */
export async function nightsFree(client: Client, unitId: string, stay: { checkIn: ISODate; checkOut: ISODate }) {
  const clash = await client.calendarBlock.findFirst({
    where: { unitId, status: "active", startDate: { lt: toDb(stay.checkOut) }, endDate: { gt: toDb(stay.checkIn) } },
    select: { id: true },
  });
  return !clash;
}

// ───────────────────────── Quotes ─────────────────────────

/** Create a priced quote; returns the raw token (shown once, in the checkout URL). */
export async function createQuote(l: PricedListing, stay: StayInput, priced: Priced, source: "direct" | "operator") {
  const token = newToken();
  const q = priced.quote;
  const row = await db.quote.create({
    data: {
      companyId: l.companyId,
      propertyId: l.propertyId,
      listingId: l.id,
      ratePlanId: priced.ratePlanId,
      tokenHash: hashToken(token),
      source,
      checkIn: toDb(stay.checkIn),
      checkOut: toDb(stay.checkOut),
      adults: stay.adults,
      children: stay.children,
      pets: stay.pets,
      snapshot: q as unknown as Prisma.InputJsonValue,
      lodgingCents: q.lodgingCents,
      discountCents: q.discount?.cents ?? 0,
      feeCents: q.feeCents,
      taxCents: q.taxCents,
      depositCents: q.depositCents,
      totalCents: q.totalCents,
      expiresAt: new Date(Date.now() + QUOTE_MINUTES * 60_000),
    },
    select: { id: true },
  });
  return { id: row.id, token };
}

// ───────────────────────── Tokens and codes ─────────────────────────

/** The trip link token is derived from the reservation id (so a retried Reserve can return it); only its hash is stored. */
export function tripToken(reservationId: string) {
  return createHmac("sha256", env().SESSION_SECRET).update(`trip:${reservationId}`).digest("base64url");
}
export const tripUrl = (reservationId: string) => `${env().APP_URL}/stay/trips/${tripToken(reservationId)}`;

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function confirmationCode() {
  let s = "";
  for (let i = 0; i < 7; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return `R${s}`;
}

// ───────────────────────── Guests ─────────────────────────

export const guestInput = z.object({
  firstName: z.string().trim().min(1, "Enter a first name.").max(80),
  lastName: z.string().trim().min(1, "Enter a last name.").max(80),
  email: z.string().trim().toLowerCase().max(254).email("Enter a valid email address."),
  phone: usPhone,
});
export type GuestInput = z.output<typeof guestInput>;

/** Find the company's guest by email or create one. Fills a missing phone; never overwrites a name staff may have corrected. */
async function upsertGuest(tx: Tx, companyId: string, g: GuestInput) {
  const found = await tx.guest.findUnique({ where: { companyId_email: { companyId, email: g.email } }, select: { id: true, phone: true, deletedAt: true } });
  if (found) {
    if ((!found.phone && g.phone) || found.deletedAt) await tx.guest.update({ where: { id: found.id }, data: { phone: found.phone ?? g.phone, deletedAt: null } });
    return found.id;
  }
  return (await tx.guest.create({ data: { companyId, firstName: g.firstName, lastName: g.lastName, email: g.email, phone: g.phone }, select: { id: true } })).id;
}

// ───────────────────────── Reserve ─────────────────────────

export type BookingResult = { id: string; confirmationCode: string; status: "pending" | "confirmed"; tripUrl: string; replayed?: boolean };

/**
 * Write a reservation for a priced stay inside `tx`. The nights are held under the unit lock
 * first (NightsTakenError if taken), then the reservation, lines and message thread are written.
 */
async function writeReservation(
  tx: Tx,
  a: {
    listing: PricedListing;
    stay: StayInput;
    priced: Priced;
    guestId: string;
    source: "direct" | "operator";
    status: "pending" | "confirmed";
    quoteId?: string | null;
    guestNotes?: string | null;
    internalNotes?: string | null;
    createdById?: string | null;
    termsAccepted: boolean;
    snapshotExtra?: Record<string, unknown>;
  },
) {
  const { listing: l, stay, priced } = a;
  const q: PriceQuote = priced.quote;
  const id = randomUUID();
  const code = confirmationCode();
  const now = new Date();
  // Hold the nights first: the unit row lock queues bookings on this unit (D-062).
  // The block names the reservation, which is created in the same transaction (FK checked at insert,
  // so the reservation row is written before the block).
  const policy = priced.cancellationPolicyId ? await tx.cancellationPolicy.findUnique({ where: { id: priced.cancellationPolicyId }, select: { id: true, name: true, summary: true, fullTerms: true, freeCancelHours: true } }) : null;
  await tx.$queryRaw`SELECT id FROM "Unit" WHERE id = ${l.unitId} FOR UPDATE`;
  await tx.reservation.create({
    data: {
      id,
      companyId: l.companyId,
      propertyId: l.propertyId,
      unitId: l.unitId,
      listingId: l.id,
      guestId: a.guestId,
      quoteId: a.quoteId ?? null,
      confirmationCode: code,
      source: a.source,
      status: a.status,
      checkIn: toDb(stay.checkIn),
      checkOut: toDb(stay.checkOut),
      nights: q.nightCount,
      adults: stay.adults,
      children: stay.children,
      pets: stay.pets,
      lodgingCents: q.lodgingCents,
      discountCents: q.discount?.cents ?? 0,
      feeCents: q.feeCents,
      taxCents: q.taxCents,
      totalCents: q.totalCents,
      depositCents: q.depositCents,
      paymentLinkUrl: l.paymentLinkUrl,
      ...paymentTerms(l, now),
      cancellationPolicyId: policy?.id ?? null,
      bookingSnapshot: {
        listing: { id: l.id, title: l.title, slug: l.slug, checkInTime: l.checkInTime, checkOutTime: l.checkOutTime, houseRules: l.houseRules },
        unit: { id: l.unit.id, name: l.unit.name },
        property: l.property,
        policy,
        quote: q,
        ratePlanId: priced.ratePlanId,
        ...a.snapshotExtra,
      } as unknown as Prisma.InputJsonValue,
      tripTokenHash: hashToken(tripToken(id)),
      guestNotes: a.guestNotes ?? null,
      internalNotes: a.internalNotes ?? null,
      termsAcceptedAt: a.termsAccepted ? now : null,
      decidedAt: a.status === "confirmed" ? now : null,
      decidedById: a.status === "confirmed" ? (a.createdById ?? null) : null,
      createdById: a.createdById ?? null,
      lines: {
        create: [
          ...q.nights.map((n, i) => ({ kind: "night" as const, date: toDb(n.date), description: `Night of ${formatISODate(n.date)}`, amountCents: n.listCents, sortOrder: i })),
          ...(q.discount ? [{ kind: "discount" as const, description: q.discount.name, amountCents: -q.discount.cents, sortOrder: 1000 }] : []),
          ...q.fees.map((f, i) => ({ kind: "fee" as const, description: f.name, amountCents: f.cents, sortOrder: 2000 + i })),
          ...q.taxes.map((t, i) => ({ kind: "tax" as const, description: t.name, amountCents: t.cents, sortOrder: 3000 + i })),
        ],
      },
      conversation: { create: { companyId: l.companyId, propertyId: l.propertyId, guestId: a.guestId } },
    },
  });
  await holdNights(tx, {
    companyId: l.companyId,
    propertyId: l.propertyId,
    unitId: l.unitId,
    listingId: l.id,
    startDate: stay.checkIn,
    endDate: stay.checkOut,
    reason: "reservation",
    source: a.source,
    reservationId: id,
    notes: `Reservation ${code}`,
    createdById: a.createdById ?? null,
  });
  if (a.status === "confirmed") await onStayConfirmed(tx, id, a.createdById ?? null);
  return { id, code };
}

export const checkoutInput = guestInput.extend({
  guestNotes: optText(2000),
  acceptTerms: z.literal(true, { message: "Please accept the house rules and cancellation policy." }),
});

/**
 * Guest checkout: turn a live quote into a reservation. Since D-085 every booking page is in
 * request mode (pending until staff accept); "instant" remains only for listings set that way
 * before, and the migration moved all of those to request mode.
 */
export async function reserveFromQuote(token: string, input: z.input<typeof checkoutInput>, ip?: string): Promise<BookingResult> {
  const d = checkoutInput.parse(input);
  const tokenHash = hashToken(token);
  const quote = await db.quote.findUnique({ where: { tokenHash }, select: { id: true, status: true, consumedAt: true, listingId: true } });
  if (!quote) throw new ValidationError("This quote isn't valid. Start again from the listing.");
  // A second click on Reserve: return the trip made moments ago with the same email.
  if (quote.status === "consumed") {
    const r = await db.reservation.findUnique({ where: { quoteId: quote.id }, select: { id: true, confirmationCode: true, status: true, guest: { select: { email: true } } } });
    if (r && r.guest.email === d.email && quote.consumedAt && Date.now() - quote.consumedAt.getTime() < REPLAY_MINUTES * 60_000)
      return { id: r.id, confirmationCode: r.confirmationCode, status: r.status === "pending" ? "pending" : "confirmed", tripUrl: tripUrl(r.id), replayed: true };
    throw new ValidationError("This quote was already used. Find your trip with your confirmation code, or start again from the listing.");
  }

  // Company date and zone are read before the transaction: inside it, only `tx` may be used
  // (another connection from the pool could deadlock when many bookings arrive at once).
  const qListing = await db.listing.findUniqueOrThrow({ where: { id: quote.listingId }, select: { companyId: true } });
  const company = await db.company.findUniqueOrThrow({ where: { id: qListing.companyId }, select: { timeZone: true } });
  const today = await companyToday(qListing.companyId);
  const result = await db.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<{ status: string; expiresAt: Date }[]>`SELECT status, "expiresAt" FROM "Quote" WHERE id = ${quote.id} FOR UPDATE`;
    if (!locked || locked.status !== "active" || locked.expiresAt.getTime() <= Date.now()) throw new ValidationError("This quote has expired. Check the dates again on the listing for a fresh price.");
    const q = await tx.quote.findUniqueOrThrow({ where: { id: quote.id } });
    const l = await loadPricedListing(tx, { id: q.listingId, status: "published" });
    if (!l) throw new ValidationError("This place isn't taking bookings right now.");
    const stay: StayInput = { checkIn: fromDb(q.checkIn), checkOut: fromDb(q.checkOut), adults: q.adults, children: q.children, pets: q.pets };
    checkStayDates(l, stay, today, company.timeZone, true);
    // The guest pays what the quote showed (it is at most 30 minutes old).
    const priced = { quote: q.snapshot as unknown as PriceQuote, ratePlanId: q.ratePlanId, cancellationPolicyId: l.cancellationPolicyId };
    const guestId = await upsertGuest(tx, l.companyId, d);
    const consumed = await tx.quote.updateMany({ where: { id: q.id, status: "active" }, data: { status: "consumed", consumedAt: new Date() } });
    if (consumed.count !== 1) throw new ValidationError("This quote was already used.");
    const status = l.bookingMode === "instant" ? ("confirmed" as const) : ("pending" as const);
    const r = await writeReservation(tx, { listing: l, stay, priced, guestId, source: "direct", status, quoteId: q.id, guestNotes: d.guestNotes, termsAccepted: true });
    await audit({ action: "reservation.create", actorId: null, companyId: l.companyId, targetType: "Reservation", targetId: r.id, propertyId: l.propertyId, meta: { code: r.code, source: "direct", status, totalCents: q.totalCents }, ip }, tx);
    return { ...r, status, listing: l, stay, totalCents: q.totalCents };
  });

  await sendBookingEmail(result.id).catch(() => undefined);
  return { id: result.id, confirmationCode: result.code, status: result.status, tripUrl: tripUrl(result.id) };
}

/** Staff booking (phone, email or walk-in): priced with today's rules, confirmed at once. */
export async function reserveForOperator(
  a: { listing: PricedListing; stay: StayInput; guest: { guestId: string } | { new: GuestInput }; guestNotes?: string | null; internalNotes?: string | null; createdById: string; today: ISODate; sendEmail: boolean },
  ip?: string,
) {
  const priced = priceStay(a.listing, a.stay);
  const l = a.listing;
  const r = await db.$transaction(async (tx) => {
    const guestId = "guestId" in a.guest ? a.guest.guestId : await upsertGuest(tx, l.companyId, a.guest.new);
    const res = await writeReservation(tx, { listing: l, stay: a.stay, priced, guestId, source: "operator", status: "confirmed", guestNotes: a.guestNotes, internalNotes: a.internalNotes, createdById: a.createdById, termsAccepted: false });
    await audit({ action: "reservation.create", actorId: a.createdById, companyId: l.companyId, targetType: "Reservation", targetId: res.id, propertyId: l.propertyId, meta: { code: res.code, source: "operator", totalCents: priced.quote.totalCents }, ip }, tx);
    return res;
  });
  const emailed = a.sendEmail ? reallySent(await sendBookingEmail(r.id).catch(() => false)) : null;
  return { id: r.id, confirmationCode: r.code, emailed };
}

// ───────────────────────── Guest emails ─────────────────────────

/**
 * D-086: where a guest pays. The shared Payment page when the company has one (the owner wants
 * no per-listing links), else a link copied from an older listing, else nothing ("we'll be in touch").
 */
export async function stayPayUrl(r: { companyId: string; confirmationCode: string; totalCents: number; paidCents: number; paymentLinkUrl: string | null }) {
  if (await hasPaymentPage(r.companyId)) return paymentPageUrl({ ref: r.confirmationCode, amountCents: r.totalCents - r.paidCents });
  return r.paymentLinkUrl;
}

async function emailContext(reservationId: string) {
  const r = await db.reservation.findUniqueOrThrow({
    where: { id: reservationId },
    include: { guest: true, listing: { select: { title: true, checkInTime: true, checkOutTime: true } }, company: { select: { name: true, guestSiteName: true, phone: true, email: true } } },
  });
  const site = r.company.guestSiteName || r.company.name;
  const payUrl = await stayPayUrl(r);
  const sign = [site, r.company.phone, r.company.email].filter(Boolean).join(" · ");
  const dates = formatRange(fromDb(r.checkIn), fromDb(r.checkOut));
  const details: [string, string][] = [
    ["Confirmation", r.confirmationCode],
    ["Place", r.listing.title],
    ["Dates", dates],
    ["Check-in", `${formatISODate(fromDb(r.checkIn))} from ${timeText(r.listing.checkInTime)}`],
    ["Check-out", `${formatISODate(fromDb(r.checkOut))} by ${timeText(r.listing.checkOutTime)}`],
    ["Guests", `${r.adults + r.children}${r.pets ? ` + ${r.pets} pet${r.pets === 1 ? "" : "s"}` : ""}`],
    ["Total", formatCents(r.totalCents)],
  ];
  return { r, site, sign, details, dates, payUrl };
}

const dueText = (d: Date | null, tz = "America/New_York") =>
  d ? d.toLocaleString("en-US", { timeZone: tz, month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : null;

/** "If nothing is paid by …, the booking is cancelled and the dates reopen." */
function releaseLine(at: Date | null) {
  const when = dueText(at);
  return when ? [`If no payment is received by ${when}, the booking will be cancelled and the dates released.`] : [];
}

export async function sendBookingEmail(reservationId: string) {
  const { r, site, sign, details, payUrl } = await emailContext(reservationId);
  const confirmed = r.status === "confirmed";
  const due = dueText(r.paymentDueAt);
  const lines = confirmed
    ? [`Your stay at ${r.listing.title} is booked. Thank you!`, `Please pay ${formatCents(r.totalCents)}${due ? ` by ${due}` : ""}.${payUrl ? " Use the button below." : " We'll be in touch about how to pay."}`, ...releaseLine(r.releaseUnpaidAt), "Please read and sign your rental agreement on your trip page before you arrive."]
    : [`We got your request to stay at ${r.listing.title}. Your dates are held, and we'll reply within 72 hours.`, "You don't need to pay anything now. Once we accept, we'll arrange payment with you."];
  return sendMail(
    stayEmail({
      template: confirmed ? "stay_confirmed" : "stay_requested",
      to: r.guest.email,
      subject: confirmed ? `Booked: ${r.listing.title}, ${formatRange(fromDb(r.checkIn), fromDb(r.checkOut))}` : `Request sent: ${r.listing.title}`,
      firstName: r.guest.firstName,
      lines,
      details,
      payUrl: confirmed ? payUrl : null,
      tripUrl: tripUrl(r.id),
      sign: sign || site,
    }),
    { companyId: r.companyId, copy: { reservationId: r.id } },
  );
}

export async function sendStatusEmail(reservationId: string, kind: "approved" | "declined" | "cancelled" | "payment_reminder" | "host_message") {
  const { r, site, sign, details, payUrl } = await emailContext(reservationId);
  const due = dueText(r.paymentDueAt);
  const owed = formatCents(r.totalCents - r.paidCents);
  const copy = {
    approved: { subject: `Accepted: ${r.listing.title}`, lines: [`Good news: your request to stay at ${r.listing.title} was accepted. The total is ${formatCents(r.totalCents)}.`, payUrl ? `Please pay ${owed}${due ? ` by ${due}` : ""}.` : `We'll be in touch about how to pay${due ? ` (by ${due})` : ""}.`, ...releaseLine(r.releaseUnpaidAt), "Please read and sign your rental agreement on your trip page before you arrive."], pay: true },
    declined: { subject: `Request not accepted: ${r.listing.title}`, lines: [`Sorry, the host couldn't accept your request for these dates. You haven't been charged.`], pay: false },
    cancelled: { subject: `Cancelled: ${r.listing.title}`, lines: [`Your reservation ${r.confirmationCode} was cancelled.${r.cancelReason ? ` Reason: ${r.cancelReason}` : ""}`, "If you paid anything, the host will contact you about a refund under the cancellation policy."], pay: false },
    payment_reminder: { subject: `Payment reminder: ${r.listing.title}`, lines: [`We haven't recorded your payment yet. ${owed} is still due${due ? ` (it was due ${due})` : ""}.`, ...(r.paidCents === 0 ? releaseLine(r.releaseUnpaidAt) : []), "If you've already paid, thank you, and please ignore this message."], pay: true },
    host_message: { subject: `New message about your stay at ${r.listing.title}`, lines: ["The host sent you a message. Open your trip page to read and reply."], pay: false },
  }[kind];
  return sendMail(
    stayEmail({
      template: `stay_${kind}`,
      to: r.guest.email,
      subject: copy.subject,
      firstName: r.guest.firstName,
      lines: copy.lines,
      details: kind === "host_message" ? details.slice(0, 3) : details,
      payUrl: copy.pay ? payUrl : null,
      tripUrl: tripUrl(r.id),
      sign: sign || site,
    }),
    { companyId: r.companyId, copy: { reservationId: r.id } },
  );
}

// ───────────────────────── Scheduled: quote expiry and unpaid reminders ─────────────────────────

/** Every 15 minutes: expire old quotes. Daily is enough for reminders, but sending is once per stay (reminderSentAt). */
export async function runStayJobs(now = new Date()) {
  const expired = await db.quote.updateMany({ where: { status: "active", expiresAt: { lte: now } }, data: { status: "expired" } });
  const due = await db.reservation.findMany({
    where: { status: "confirmed", paymentState: { not: "paid" }, paymentDueAt: { lt: now }, reminderSentAt: null },
    select: { id: true },
    take: 200,
  });
  let reminders = 0;
  for (const r of due) {
    const claimed = await db.reservation.updateMany({ where: { id: r.id, reminderSentAt: null }, data: { reminderSentAt: now } });
    if (claimed.count !== 1) continue;
    if (await sendStatusEmail(r.id, "payment_reminder").catch(() => false)) reminders++;
  }
  return { quotesExpired: expired.count, paymentReminders: reminders, requestReminders: await remindWaitingRequests(now), holdsReleased: await releaseUnpaidStays(now), ...(await sweepStayOps()) };
}

export const REQUEST_REMIND_HOURS = 72;

/** D-085: a request still unanswered after 72 hours keeps its dates held, and staff get one reminder. */
export async function remindWaitingRequests(now = new Date()) {
  const due = await db.reservation.findMany({
    where: { status: "pending", requestRemindedAt: null, createdAt: { lte: new Date(now.getTime() - REQUEST_REMIND_HOURS * 3_600_000) } },
    select: { id: true, companyId: true, propertyId: true, confirmationCode: true, checkIn: true, checkOut: true, listing: { select: { title: true } }, guest: { select: { firstName: true, lastName: true } } },
    take: 200,
  });
  let sent = 0;
  for (const r of due) {
    const claimed = await db.reservation.updateMany({ where: { id: r.id, requestRemindedAt: null }, data: { requestRemindedAt: now } });
    if (claimed.count !== 1) continue;
    await notifyStaff({
      companyId: r.companyId,
      propertyId: r.propertyId,
      kind: "request_waiting",
      subject: `Request waiting 3 days: ${r.listing.title}`,
      lines: [`${r.guest.firstName} ${r.guest.lastName} asked for ${formatRange(fromDb(r.checkIn), fromDb(r.checkOut))} (${r.confirmationCode}) and hasn't had an answer yet.`, "The dates stay held until you accept or decline. The guest was told you'd reply within 72 hours."],
      path: `/st/reservations/${r.id}`,
      action: "Answer the request",
      dedupeKey: `request-waiting:${r.id}`,
    });
    sent++;
  }
  return sent;
}


export const RELEASE_REASON = "No payment was received by the payment deadline, so the hold on these dates was released.";

/**
 * D-074: a confirmed stay with nothing paid by its release time is cancelled and its nights reopen.
 * A stay with any payment is left for staff. The release time was fixed at booking (or acceptance).
 */
export async function releaseUnpaidStays(now = new Date()) {
  const due = await db.reservation.findMany({
    where: { status: "confirmed", paidCents: 0, releaseUnpaidAt: { lte: now } },
    select: { id: true, companyId: true, propertyId: true, confirmationCode: true },
    take: 200,
  });
  let released = 0;
  for (const r of due) {
    const done = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Reservation" WHERE id = ${r.id} FOR UPDATE`;
      // Re-check under the lock: a payment recorded a moment ago keeps the stay.
      const moved = await tx.reservation.updateMany({
        where: { id: r.id, status: "confirmed", paidCents: 0, releaseUnpaidAt: { lte: now } },
        data: { status: "cancelled", cancelledAt: now, cancelReason: RELEASE_REASON },
      });
      if (moved.count !== 1) return false;
      await tx.calendarBlock.updateMany({ where: { reservationId: r.id, status: "active" }, data: { status: "released", releasedAt: now } });
      await onStayClosed(tx, r.id, "cancelled", null);
      await audit({ action: "reservation.release_unpaid", companyId: r.companyId, targetType: "Reservation", targetId: r.id, propertyId: r.propertyId, meta: { code: r.confirmationCode } }, tx);
      return true;
    });
    if (!done) continue;
    released++;
    await sendStatusEmail(r.id, "cancelled").catch(() => undefined);
    await notifyCancelled(r.id, "Released automatically: nothing was paid by the payment deadline.", null);
  }
  return released;
}
