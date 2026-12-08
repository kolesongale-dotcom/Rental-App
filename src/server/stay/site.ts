import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { hit } from "@/lib/auth/rate-limit";
import { hashToken } from "@/lib/auth/tokens";
import { sendMail } from "@/lib/mail";
import { stayEmail } from "@/lib/mail/templates";
import { addDays, addMonths, formatRange, fromDb, toDb, type ISODate } from "@/lib/dates";
import { effectivePricing } from "@/lib/stays/listing";
import { stayNights } from "@/lib/stays/pricing";
import type { Quote as PriceQuote } from "@/lib/stays/pricing";
import type { ReservationStatusValue } from "@/lib/stays/reservation";
import { companyToday } from "../company";
import { ValidationError } from "../errors";
import { checkoutInput, checkStayDates, createQuote, loadPricedListing, nightsFree, priceStay, reserveFromQuote, stayInput, tripUrl, type StayInput } from "../st/booking";
import { NightsTakenError } from "../st/calendar";
import { isOverlapError } from "../st/common";
import { notifyStaff } from "../notify-staff";
import { tripNotices } from "../inbox";
import { formatCents } from "@/lib/money";

/**
 * The public guest site (/stay), adapted from Openfront Rental's storefront (MIT).
 * No staff session is used or accepted here: every read starts from a published listing,
 * a quote token or a trip token, and only the guest-facing fields leave this file.
 * Pages are rate-limited per IP; tokens are 256-bit (quotes) or HMAC-derived (trips).
 */

export class RateLimitedError extends ValidationError {
  constructor() {
    super("Too many tries. Please wait a few minutes and try again.");
  }
}

async function limit(key: string, max: number, windowSeconds: number) {
  const r = await hit(key, max, windowSeconds);
  if (!r.ok) throw new RateLimitedError();
}

/** This app serves one company's guest site. */
export async function siteCompany() {
  return db.company.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true, name: true, guestSiteName: true, phone: true, email: true, timeZone: true } });
}

// ───────────────────────── Listings ─────────────────────────

const cardSelect = {
  id: true,
  slug: true,
  title: true,
  subtitle: true,
  bookingMode: true,
  minStay: true,
  baseNightlyCents: true,
  amenities: true,
  unit: { select: { capacity: true, bedrooms: true, bathroomsHalfUnits: true } },
  property: { select: { city: true, state: true } },
  ratePlans: { select: { id: true, name: true, status: true, isDefault: true, baseNightlyCents: true, minStay: true, maxStay: true, weeklyDiscountBps: true, monthlyDiscountBps: true, cancellationPolicyId: true } },
  maxStay: true,
  cancellationPolicyId: true,
} as const;

export async function publishedListings() {
  const company = await siteCompany();
  if (!company) return { company: null, listings: [] };
  const rows = await db.listing.findMany({ where: { companyId: company.id, status: "published", deletedAt: null }, select: cardSelect, orderBy: { title: "asc" } });
  return {
    company,
    listings: rows.map((l) => {
      const p = effectivePricing(l, l.ratePlans);
      return { id: l.id, slug: l.slug, title: l.title, subtitle: l.subtitle, place: `${l.property.city}, ${l.property.state}`, sleeps: l.unit.capacity ?? 1, bedrooms: l.unit.bedrooms ?? 0, baths: (l.unit.bathroomsHalfUnits ?? 0) / 2, fromCents: p.baseNightlyCents, minStay: p.minStay, instant: l.bookingMode === "instant", amenities: l.amenities.slice(0, 4) };
    }),
  };
}

export async function getPublicListing(slug: string) {
  const company = await siteCompany();
  if (!company || !/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  const l = await db.listing.findFirst({
    where: { companyId: company.id, slug, status: "published", deletedAt: null },
    select: {
      ...cardSelect,
      description: true,
      houseRules: true,
      checkInTime: true,
      checkOutTime: true,
      securityDepositCents: true,
      advanceNoticeHours: true,
      bookingWindowDays: true,
      unitId: true,
      fees: { where: { isActive: true, required: true }, select: { name: true, calc: true, amountCents: true, percentBps: true, feeType: true } },
    },
  });
  if (!l) return null;
  const p = effectivePricing(l, l.ratePlans);
  const policy = p.cancellationPolicyId ? await db.cancellationPolicy.findUnique({ where: { id: p.cancellationPolicyId }, select: { name: true, summary: true, fullTerms: true } }) : null;
  const today = await companyToday(company.id);
  return {
    company,
    today,
    listing: {
      id: l.id,
      slug: l.slug,
      title: l.title,
      subtitle: l.subtitle,
      description: l.description,
      place: `${l.property.city}, ${l.property.state}`,
      sleeps: l.unit.capacity ?? 1,
      bedrooms: l.unit.bedrooms ?? 0,
      baths: (l.unit.bathroomsHalfUnits ?? 0) / 2,
      amenities: l.amenities,
      houseRules: l.houseRules,
      checkInTime: l.checkInTime,
      checkOutTime: l.checkOutTime,
      instant: l.bookingMode === "instant",
      fromCents: p.baseNightlyCents,
      minStay: p.minStay,
      maxStay: p.maxStay,
      depositCents: l.securityDepositCents,
      advanceNoticeHours: l.advanceNoticeHours,
      bookingWindowDays: l.bookingWindowDays,
      fees: l.fees,
      policy,
    },
    taken: await takenNights(l.unitId, today, addMonths(today, 3)),
  };
}
export type PublicListing = NonNullable<Awaited<ReturnType<typeof getPublicListing>>>;

/** Nights that can't be booked between two dates (dates only: no reasons or guest details). */
async function takenNights(unitId: string, from: ISODate, to: ISODate) {
  const blocks = await db.calendarBlock.findMany({
    where: { unitId, status: "active", startDate: { lt: toDb(to) }, endDate: { gt: toDb(from) } },
    select: { startDate: true, endDate: true },
  });
  const out = new Set<string>();
  for (const b of blocks) for (const n of stayNights(fromDb(b.startDate), fromDb(b.endDate))) if (n >= from && n < to) out.add(n);
  return [...out].sort();
}

// ───────────────────────── Quote → checkout → reservation ─────────────────────────

/** Price the dates and create a 30-minute quote. Returns the checkout token. */
export async function requestQuote(slug: string, input: z.input<typeof stayInput>, ip: string | null) {
  await limit(`stay-quote:${ip ?? "unknown"}`, 60, 15 * 60);
  const d = stayInput.parse(input) as StayInput;
  const company = await siteCompany();
  if (!company) throw new ValidationError("This place isn't taking bookings right now.");
  const l = await loadPricedListing(db, { companyId: company.id, slug, status: "published" });
  if (!l) throw new ValidationError("This place isn't taking bookings right now.");
  checkStayDates(l, d, await companyToday(company.id), company.timeZone, true);
  if (!(await nightsFree(db, l.unitId, d))) throw new ValidationError("Some of those nights are already booked. Try other dates.", "checkIn");
  const priced = priceStay(l, d);
  const q = await createQuote(l, d, priced, "direct");
  return { token: q.token };
}

export async function getCheckout(token: string) {
  if (!/^[\w-]{20,100}$/.test(token)) return null;
  const q = await db.quote.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { listing: { select: { title: true, slug: true, subtitle: true, houseRules: true, checkInTime: true, checkOutTime: true, bookingMode: true, paymentDueHours: true, releaseUnpaidDays: true, cancellationPolicyId: true, ratePlans: { select: { id: true, name: true, status: true, isDefault: true, baseNightlyCents: true, minStay: true, maxStay: true, weeklyDiscountBps: true, monthlyDiscountBps: true, cancellationPolicyId: true } }, baseNightlyCents: true, minStay: true, maxStay: true, property: { select: { city: true, state: true } } } } },
  });
  if (!q) return null;
  const l = q.listing;
  const pid = effectivePricing(l, l.ratePlans).cancellationPolicyId;
  const policy = pid ? await db.cancellationPolicy.findUnique({ where: { id: pid }, select: { name: true, summary: true, fullTerms: true } }) : null;
  const expired = q.status === "expired" || (q.status === "active" && q.expiresAt <= new Date());
  return {
    state: q.status === "consumed" ? ("used" as const) : expired || q.status === "cancelled" ? ("expired" as const) : ("open" as const),
    expiresAt: q.expiresAt,
    checkIn: fromDb(q.checkIn),
    checkOut: fromDb(q.checkOut),
    adults: q.adults,
    children: q.children,
    pets: q.pets,
    price: q.snapshot as unknown as PriceQuote,
    listing: { title: l.title, slug: l.slug, subtitle: l.subtitle, place: `${l.property.city}, ${l.property.state}`, houseRules: l.houseRules, checkInTime: l.checkInTime, checkOutTime: l.checkOutTime, instant: l.bookingMode === "instant", paymentDueHours: l.paymentDueHours, releaseUnpaidDays: l.releaseUnpaidDays },
    policy,
  };
}

export async function reserve(token: string, input: z.input<typeof checkoutInput>, ip: string | null) {
  await limit(`stay-reserve:${ip ?? "unknown"}`, 10, 15 * 60);
  if (!/^[\w-]{20,100}$/.test(token)) throw new ValidationError("This quote isn't valid. Start again from the listing.");
  try {
    const result = await reserveFromQuote(token, input, ip ?? undefined);
    if (!result.replayed) await notifyNewBooking(result.id);
    return result;
  } catch (e) {
    if (e instanceof NightsTakenError || isOverlapError(e)) throw new ValidationError("Sorry, those nights were just booked by someone else. Pick other dates on the listing.");
    throw e;
  }
}

// ───────────────────────── Trips ─────────────────────────

async function tripByToken(token: string) {
  if (!/^[\w-]{20,100}$/.test(token)) return null;
  return db.reservation.findUnique({
    where: { tripTokenHash: hashToken(token) },
    include: {
      guest: { select: { firstName: true, lastName: true, email: true, phone: true } },
      listing: { select: { title: true, slug: true, checkInTime: true, checkOutTime: true, houseRules: true } },
      property: { select: { name: true, address1: true, address2: true, city: true, state: true, zip: true } },
      lines: { orderBy: { sortOrder: "asc" }, select: { kind: true, description: true, amountCents: true } },
      conversation: { select: { id: true, messages: { orderBy: { createdAt: "asc" }, take: 300, select: { id: true, direction: true, body: true, createdAt: true } } } },
      company: { select: { name: true, guestSiteName: true, phone: true, email: true } },
      agreements: { where: { status: { not: "void" } }, select: { status: true, version: true, signerName: true, signedAt: true }, take: 1 },
      deposit: { select: { status: true, amountCents: true, keptCents: true, keptReason: true } },
    },
  });
}

export async function getTrip(token: string) {
  const r = await tripByToken(token);
  if (!r) return null;
  if (r.conversation) await db.conversation.update({ where: { id: r.conversation.id }, data: { guestReadAt: new Date() } });
  const snap = r.bookingSnapshot as { policy?: { name: string; summary: string; fullTerms: string | null } | null; quote?: PriceQuote };
  const status = r.status as ReservationStatusValue;
  // The street address is shown once the stay is confirmed.
  const showAddress = status === "confirmed" || status === "in_stay" || status === "completed";
  const nightsLines = r.lines.filter((l) => l.kind === "night");
  // D-084: copies of the emails sent about this stay; opening the trip page counts as reading them.
  const updates = await tripNotices(r.id);
  if (updates.some((u) => !u.read)) await db.notification.updateMany({ where: { reservationId: r.id, audience: "guest", readAt: null }, data: { readAt: new Date() } });
  return {
    updates,
    code: r.confirmationCode,
    status,
    checkIn: fromDb(r.checkIn),
    checkOut: fromDb(r.checkOut),
    nights: r.nights,
    adults: r.adults,
    children: r.children,
    pets: r.pets,
    guest: r.guest,
    listing: r.listing,
    address: showAddress ? r.property : null,
    place: `${r.property.city}, ${r.property.state}`,
    money: {
      nightsCents: nightsLines.reduce((a, l) => a + l.amountCents, 0),
      other: r.lines.filter((l) => l.kind !== "night"),
      totalCents: r.totalCents,
      paidCents: r.paidCents,
      balanceCents: r.totalCents - r.paidCents,
      depositCents: r.depositCents,
      paymentState: r.paymentState,
      paymentLinkUrl: r.paymentLinkUrl,
      paymentDueAt: r.paymentDueAt,
      includedTaxes: snap.quote?.includedTaxes ?? [],
    },
    policy: snap.policy ?? null,
    cancelReason: status === "cancelled" || status === "declined" ? r.cancelReason : null,
    messages: r.conversation?.messages ?? [],
    host: { name: r.company.guestSiteName || r.company.name, phone: r.company.phone, email: r.company.email },
    agreement: r.agreements[0] ?? null,
    deposit: r.deposit,
  };
}
export type Trip = NonNullable<Awaited<ReturnType<typeof getTrip>>>;

export const guestMessageInput = z.object({ body: z.string().trim().min(1, "Write a message.").max(4000, "Keep it under 4,000 characters.") });

export async function sendGuestMessage(token: string, input: z.input<typeof guestMessageInput>, ip: string | null) {
  const d = guestMessageInput.parse(input);
  const r = await tripByToken(token);
  if (!r || !r.conversation) throw new ValidationError("This trip link isn't valid.");
  await limit(`stay-message:${r.id}`, 20, 60 * 60);
  const now = new Date();
  // One staff email per burst: skip if the guest already wrote in the last 30 minutes with no reply since.
  const last = r.conversation.messages.at(-1);
  const quiet = !last || last.direction !== "from_guest" || now.getTime() - last.createdAt.getTime() > 30 * 60_000;
  await db.$transaction(async (tx) => {
    await tx.message.create({ data: { conversationId: r.conversation!.id, direction: "from_guest", body: d.body } });
    await tx.conversation.update({ where: { id: r.conversation!.id }, data: { lastMessageAt: now, guestReadAt: now } });
    await audit({ action: "message.guest", companyId: r.companyId, targetType: "Conversation", targetId: r.conversation!.id, propertyId: r.propertyId, ip }, tx);
  });
  if (quiet) {
    await notifyStaff({
      companyId: r.companyId,
      propertyId: r.propertyId,
      kind: "guest_message",
      subject: `Message from ${r.guest.firstName} ${r.guest.lastName} (${r.listing.title})`,
      lines: [`${r.guest.firstName} ${r.guest.lastName} wrote about their stay ${r.confirmationCode}:`, d.body.length > 500 ? `${d.body.slice(0, 500)}…` : d.body],
      path: `/st/messages/${r.conversation.id}`,
      action: "Open the conversation",
    });
  }
}

/** Tell staff about a booking or request from the website (D-076). */
async function notifyNewBooking(reservationId: string) {
  const r = await db.reservation.findUnique({
    where: { id: reservationId },
    select: { companyId: true, propertyId: true, status: true, confirmationCode: true, checkIn: true, checkOut: true, nights: true, adults: true, children: true, totalCents: true, guestNotes: true, guest: { select: { firstName: true, lastName: true } }, listing: { select: { title: true } } },
  });
  if (!r) return;
  const request = r.status === "pending";
  const range = formatRange(fromDb(r.checkIn)!, fromDb(r.checkOut)!);
  await notifyStaff({
    companyId: r.companyId,
    propertyId: r.propertyId,
    kind: "new_booking",
    subject: `${request ? "Booking request" : "New booking"}: ${r.listing.title}, ${range}`,
    lines: [
      `${r.guest.firstName} ${r.guest.lastName} ${request ? "asked to book" : "booked"} ${r.listing.title} for ${range} (${r.nights} ${r.nights === 1 ? "night" : "nights"}, ${r.adults + r.children} ${r.adults + r.children === 1 ? "guest" : "guests"}), ${formatCents(r.totalCents)}. Confirmation ${r.confirmationCode}.`,
      ...(request ? ["Accept or decline it in the app."] : []),
      ...(r.guestNotes ? [`Note from the guest: ${r.guestNotes}`] : []),
    ],
    path: `/st/reservations/${reservationId}`,
    action: request ? "Review the request" : "Open the reservation",
  });
}

export const findTripInput = z.object({
  code: z.string().trim().toUpperCase().regex(/^R[A-Z0-9]{7}$/, "Enter the 8-character code from your confirmation email (it starts with R)."),
  email: z.string().trim().toLowerCase().max(254).email("Enter the email you booked with."),
});

/** Email the trip link if the code and email match. The answer is the same either way. */
export async function findTrip(input: z.input<typeof findTripInput>, ip: string | null) {
  const d = findTripInput.parse(input);
  await limit(`stay-find:${ip ?? "unknown"}`, 10, 15 * 60);
  await limit(`stay-find-email:${d.email}`, 5, 60 * 60);
  const r = await db.reservation.findUnique({ where: { confirmationCode: d.code }, select: { id: true, checkIn: true, checkOut: true, guest: { select: { email: true, firstName: true } }, listing: { select: { title: true } }, company: { select: { name: true, guestSiteName: true } } } });
  if (!r || r.guest.email !== d.email) return;
  await sendMail(
    stayEmail({
      template: "stay_trip_link",
      to: r.guest.email,
      subject: `Your trip link: ${r.listing.title}`,
      firstName: r.guest.firstName,
      lines: [`Here's the link to your stay at ${r.listing.title} (${formatRange(fromDb(r.checkIn), addDays(fromDb(r.checkOut), 0))}). Keep it private: anyone with it can see your trip.`],
      tripUrl: tripUrl(r.id),
      sign: r.company.guestSiteName || r.company.name,
    }),
  ).catch(() => undefined);
}
