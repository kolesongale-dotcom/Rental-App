import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { authorize, can, canProperty } from "@/lib/permissions/authorize";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import { db } from "@/lib/db";
import { fromDb, isISODate, toDb } from "@/lib/dates";
import { parseDollars } from "@/lib/money";
import { BED_TYPES, type Bedroom, effectivePricing, listingReadiness } from "@/lib/stays/listing";
import { PricingError, quoteStay } from "@/lib/stays/pricing";
import type { Prisma } from "@/generated/prisma/client";
import { companyToday, slugify } from "../company";
import { ValidationError } from "../errors";
import { paymentLink } from "../lt/leases";
import { saveUpload } from "../files";
import { readPhoto } from "../images";
import { storage } from "@/lib/storage";
import { dollarsToCents, lines, listParams, optText, optWholeNumber, pageSlice, percent, reqText, timeOfDay, wholeNumber, yesNo } from "./common";

/**
 * Listings: the guest-facing page for each short-term unit (adapted from Openfront Rental
 * listings, MIT). One current listing per unit (DB index). Pricing comes from the listing's
 * base rate or its default rate plan (see effectivePricing).
 */

const planSelect = { id: true, name: true, status: true, isDefault: true, baseNightlyCents: true, minStay: true, maxStay: true, weeklyDiscountBps: true, monthlyDiscountBps: true, cancellationPolicyId: true } as const;

export const listingInput = z
  .object({
    unitId: z.string().min(1, "Choose a unit.").max(50),
    title: reqText(120, "Enter a title."),
    slug: z.string().trim().max(80).optional(),
    subtitle: optText(160),
    description: optText(5000),
    bookingMode: z.enum(["instant", "request"]).default("instant"),
    baseNightly: dollarsToCents(),
    securityDeposit: dollarsToCents(),
    minStay: wholeNumber(1, 365, "the minimum stay"),
    maxStay: optWholeNumber(1, 365, "the maximum stay"),
    advanceNoticeHours: wholeNumber(0, 720, "advance notice"),
    bookingWindowDays: wholeNumber(1, 730, "the booking window"),
    checkInTime: timeOfDay,
    checkOutTime: timeOfDay,
    houseRules: lines(30, 300),
    amenities: lines(60, 80),
    paymentLinkUrl: paymentLink,
    paymentDueHours: wholeNumber(1, 720, "the payment due time"),
    releaseUnpaidDays: optWholeNumber(1, 30, "the days before an unpaid stay is released"),
    cancellationPolicyId: optText(50),
  })
  .strict()
  .superRefine((v, c) => {
    if (v.maxStay != null && v.maxStay < v.minStay) c.addIssue({ code: "custom", path: ["maxStay"], message: "The maximum stay can't be shorter than the minimum." });
    if (v.slug && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(v.slug)) c.addIssue({ code: "custom", path: ["slug"], message: "Use lowercase letters, numbers and dashes." });
  });

export type ListingInput = z.input<typeof listingInput>;

async function checkPolicy(ctx: StaffContext, policyId: string | null) {
  if (!policyId) return;
  const p = await scopedDb(ctx).cancellationPolicy.findFirst({ where: { id: policyId, isActive: true }, select: { id: true } });
  if (!p) throw new ValidationError("Choose a cancellation policy from the list.", "cancellationPolicyId");
}

async function uniqueSlug(ctx: StaffContext, wanted: string, exceptId?: string) {
  const base = slugify(wanted);
  // Slugs are unique across the company, including listings in properties this user can't see.
  const taken = new Set(
    (await db.listing.findMany({ where: { companyId: ctx.companyId, slug: { startsWith: base }, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { slug: true } })).map((l) => l.slug),
  );
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
}

const isUnique = (e: unknown, index: string) => e instanceof Error && JSON.stringify(e).includes(index);

export async function createListing(ctx: StaffContext, input: ListingInput, ip?: string) {
  const d = listingInput.parse(input);
  const unit = await scopedDb(ctx).unit.findFirst({ where: { id: d.unitId, deletedAt: null }, select: { id: true, propertyId: true, kind: true } });
  if (!unit) throw new ValidationError("Choose a unit.", "unitId");
  authorize(ctx, "listings.manage", { propertyId: unit.propertyId });
  if (unit.kind === "long_term") throw new ValidationError("Only short-term units (or ones that are both) can have a listing.", "unitId");
  await checkPolicy(ctx, d.cancellationPolicyId);
  const { baseNightly, securityDeposit, slug, ...rest } = d;
  try {
    const l = await scopedDb(ctx).listing.create({
      data: { ...rest, companyId: ctx.companyId, propertyId: unit.propertyId, slug: await uniqueSlug(ctx, slug || d.title), baseNightlyCents: baseNightly, securityDepositCents: securityDeposit },
      select: { id: true, propertyId: true },
    });
    await audit({ action: "listings.create", actorId: ctx.userId, companyId: ctx.companyId, targetType: "listing", targetId: l.id, propertyId: l.propertyId, meta: { title: d.title }, ip });
    return l;
  } catch (e) {
    if (isUnique(e, "listing_one_per_unit") || isUnique(e, "unitId")) throw new ValidationError("This unit already has a listing. Open it from the list instead.", "unitId");
    throw e;
  }
}

async function findListing(ctx: StaffContext, id: string) {
  const l = await scopedDb(ctx).listing.findFirst({ where: { id, deletedAt: null }, select: { id: true, propertyId: true, unitId: true, status: true, title: true } });
  if (!l) throw new NotFoundError();
  return l;
}

export async function updateListing(ctx: StaffContext, id: string, input: ListingInput, ip?: string) {
  const d = listingInput.parse(input);
  const l = await findListing(ctx, id);
  authorize(ctx, "listings.manage", { propertyId: l.propertyId });
  if (l.status === "archived") throw new ValidationError("An archived listing can't be changed.");
  if (d.unitId !== l.unitId) throw new ValidationError("A listing stays on its unit. Archive it and create one on the other unit.", "unitId");
  await checkPolicy(ctx, d.cancellationPolicyId);
  const { baseNightly, securityDeposit, slug, unitId: _unit, ...rest } = d;
  void _unit;
  await scopedDb(ctx).listing.update({
    where: { id },
    data: { ...rest, slug: slug ? await uniqueSlug(ctx, slug, id) : undefined, baseNightlyCents: baseNightly, securityDepositCents: securityDeposit },
  });
  await audit({ action: "listings.update", actorId: ctx.userId, companyId: ctx.companyId, targetType: "listing", targetId: id, propertyId: l.propertyId, meta: { title: d.title }, ip });
}

const statusInput = z.object({ op: z.enum(["publish", "pause", "unpublish", "archive"]) }).strict();

/** Publish needs a nightly rate; the other readiness gaps are warnings shown before publishing. */
export async function setListingStatus(ctx: StaffContext, id: string, input: z.input<typeof statusInput>, ip?: string) {
  const { op } = statusInput.parse(input);
  const l = await findListing(ctx, id);
  authorize(ctx, "listings.manage", { propertyId: l.propertyId });
  if (l.status === "archived") throw new ValidationError("This listing is archived.");
  if (op === "publish") {
    const full = await getListing(ctx, id);
    if (!full.readiness.find((r) => r.id === "rate")!.ready) throw new ValidationError("Set a nightly rate before publishing.");
  }
  const status = { publish: "published", pause: "paused", unpublish: "draft", archive: "archived" } as const;
  await scopedDb(ctx).listing.update({ where: { id }, data: { status: status[op], ...(op === "publish" ? { publishedAt: new Date() } : {}) } });
  await audit({ action: `listings.${op}`, actorId: ctx.userId, companyId: ctx.companyId, targetType: "listing", targetId: id, propertyId: l.propertyId, ip });
}

// ───────────────────────── Reading ─────────────────────────

const listingInclude = {
  property: { select: { id: true, name: true, city: true, state: true } },
  unit: { select: { id: true, name: true, capacity: true, bedrooms: true, bathroomsHalfUnits: true } },
  ratePlans: { select: planSelect, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] },
  cancellationPolicy: { select: { id: true, name: true } },
} satisfies Prisma.ListingInclude;

type ListingRow = Prisma.ListingGetPayload<{ include: typeof listingInclude }>;

function shape(l: ListingRow) {
  const pricing = effectivePricing(l, l.ratePlans);
  const readiness = listingReadiness({ ...l, nightlyCents: pricing.baseNightlyCents, cancellationPolicyId: pricing.cancellationPolicyId, unitCapacity: l.unit.capacity });
  return {
    id: l.id,
    title: l.title,
    slug: l.slug,
    status: l.status,
    bookingMode: l.bookingMode,
    property: l.property,
    unit: l.unit,
    minStay: pricing.minStay,
    maxStay: pricing.maxStay,
    nightlyCents: pricing.baseNightlyCents,
    plan: pricing.plan ? { id: pricing.plan.id, name: pricing.plan.name } : null,
    policy: l.cancellationPolicy,
    readiness,
    ready: readiness.every((r) => r.ready),
  };
}

export const LISTING_VIEWS = ["all", "attention", "published", "unpublished"] as const;

export async function listingTable(ctx: StaffContext, sp: Record<string, string | string[] | undefined>, propertyId?: string | null) {
  authorize(ctx, "listings.view", { propertyId });
  const p = listParams(sp, LISTING_VIEWS, "all");
  const rows = (
    await scopedDb(ctx).listing.findMany({
      where: { deletedAt: null, ...(propertyId ? { propertyId } : {}) },
      include: listingInclude,
      orderBy: [{ property: { name: "asc" } }, { title: "asc" }],
    })
  ).map(shape);
  const live = rows.filter((r) => r.status !== "archived");
  const inView = (r: (typeof rows)[number], v: (typeof LISTING_VIEWS)[number]) =>
    v === "all" ? r.status !== "archived" : v === "attention" ? r.status !== "archived" && !r.ready : v === "published" ? r.status === "published" : r.status === "draft" || r.status === "paused" || r.status === "archived";
  const q = p.q.toLowerCase();
  const matching = rows.filter((r) => inView(r, p.view) && (!q || `${r.title} ${r.property.name} ${r.unit.name}`.toLowerCase().includes(q)));
  const units = await scopedDb(ctx).unit.count({ where: { kind: { in: ["short_term", "both"] }, deletedAt: null, ...(propertyId ? { propertyId } : {}) } });
  return {
    ...p,
    page: pageSlice(matching, p.page),
    matching: matching.length,
    total: live.length,
    counts: Object.fromEntries(LISTING_VIEWS.map((v) => [v, rows.filter((r) => inView(r, v)).length])) as Record<(typeof LISTING_VIEWS)[number], number>,
    stats: {
      live: rows.filter((r) => r.status === "published").length,
      attention: live.filter((r) => !r.ready).length,
      unitsWithout: Math.max(0, units - live.length),
      averageNightly: live.length ? Math.round(live.reduce((a, r) => a + r.nightlyCents, 0) / live.length) : 0,
    },
  };
}

export async function getListing(ctx: StaffContext, id: string) {
  authorize(ctx, "listings.view");
  const l = await scopedDb(ctx).listing.findFirst({
    where: { id, deletedAt: null },
    include: {
      ...listingInclude,
      property: { select: { id: true, name: true, address1: true, city: true, state: true, zip: true } },
      fees: { orderBy: { createdAt: "asc" } },
      taxRules: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!l) throw new NotFoundError();
  const today = await companyToday(ctx.companyId);
  const holds = can(ctx, "calendar.view")
    ? await scopedDb(ctx).calendarBlock.findMany({ where: { unitId: l.unitId, status: "active", endDate: { gt: toDb(today) } }, orderBy: { startDate: "asc" }, take: 8 })
    : [];
  return {
    ...shape(l),
    raw: {
      subtitle: l.subtitle,
      description: l.description,
      baseNightlyCents: l.baseNightlyCents,
      securityDepositCents: l.securityDepositCents,
      minStay: l.minStay,
      maxStay: l.maxStay,
      advanceNoticeHours: l.advanceNoticeHours,
      bookingWindowDays: l.bookingWindowDays,
      checkInTime: l.checkInTime,
      checkOutTime: l.checkOutTime,
      houseRules: l.houseRules,
      amenities: l.amenities,
      paymentLinkUrl: l.paymentLinkUrl,
      paymentDueHours: l.paymentDueHours,
      releaseUnpaidDays: l.releaseUnpaidDays,
      cancellationPolicyId: l.cancellationPolicyId,
      publishedAt: l.publishedAt?.toISOString() ?? null,
    },
    propertyAddress: l.property,
    ratePlans: l.ratePlans,
    fees: l.fees,
    taxes: l.taxRules,
    holds: holds.map((h) => ({ id: h.id, reason: h.reason, startDate: fromDb(h.startDate), endDate: fromDb(h.endDate), notes: h.notes })),
    today,
  };
}

export type ListingDetail = Awaited<ReturnType<typeof getListing>>;

/** Units a new listing can go on (short-term, in scope, without a current listing). */
export async function listingFormDeps(ctx: StaffContext) {
  const [units, policies] = await Promise.all([
    scopedDb(ctx).unit.findMany({
      where: { kind: { in: ["short_term", "both"] }, deletedAt: null },
      select: { id: true, name: true, capacity: true, property: { select: { id: true, name: true } }, listings: { where: { deletedAt: null, status: { not: "archived" } }, select: { id: true } } },
      orderBy: [{ property: { name: "asc" } }, { name: "asc" }],
    }),
    scopedDb(ctx).cancellationPolicy.findMany({ where: { isActive: true }, select: { id: true, name: true, summary: true }, orderBy: { name: "asc" } }),
  ]);
  return {
    units: (can(ctx, "listings.manage") ? units : []).map((u) => ({ id: u.id, label: `${u.property.name} · ${u.name}`, capacity: u.capacity, taken: u.listings.length > 0 })),
    policies,
  };
}

// ───────────────────────── Fees and taxes ─────────────────────────

export const feeInput = z
  .object({
    name: reqText(80, "Enter a name."),
    feeType: z.enum(["cleaning", "pet", "extra_guest", "other"]),
    calc: z.enum(["fixed", "per_night", "per_guest", "percentage"]),
    amount: dollarsToCents(),
    percent: percent(0, 10000),
    taxable: yesNo,
    required: yesNo,
    isActive: yesNo,
  })
  .strict()
  .superRefine((v, c) => {
    if (v.calc === "percentage" && !v.percent) c.addIssue({ code: "custom", path: ["percent"], message: "Enter a percentage above 0." });
    if (v.calc !== "percentage" && !v.amount) c.addIssue({ code: "custom", path: ["amount"], message: "Enter an amount above $0." });
  });

async function manageListing(ctx: StaffContext, listingId: string, permission: "listings.manage" | "rates.manage" = "listings.manage") {
  const l = await findListing(ctx, listingId);
  authorize(ctx, permission, { propertyId: l.propertyId });
  if (l.status === "archived") throw new ValidationError("This listing is archived.");
  return l;
}

export async function saveFee(ctx: StaffContext, listingId: string, feeId: string | null, input: z.input<typeof feeInput>, ip?: string) {
  const d = feeInput.parse(input);
  const l = await manageListing(ctx, listingId, "rates.manage");
  const data = { name: d.name, feeType: d.feeType, calc: d.calc, amountCents: d.calc === "percentage" ? 0 : d.amount, percentBps: d.calc === "percentage" ? d.percent! : 0, taxable: d.taxable, required: d.required, isActive: d.isActive };
  if (feeId) {
    const f = await scopedDb(ctx).fee.findFirst({ where: { id: feeId, listingId }, select: { id: true } });
    if (!f) throw new NotFoundError();
    await scopedDb(ctx).fee.update({ where: { id: feeId }, data });
  } else {
    await scopedDb(ctx).listing.update({ where: { id: listingId }, data: { fees: { create: data } } });
  }
  await audit({ action: feeId ? "listings.fee_update" : "listings.fee_create", actorId: ctx.userId, companyId: ctx.companyId, targetType: "listing", targetId: listingId, propertyId: l.propertyId, meta: data, ip });
}

export async function deleteFee(ctx: StaffContext, listingId: string, feeId: string, ip?: string) {
  const l = await manageListing(ctx, listingId, "rates.manage");
  const r = await scopedDb(ctx).fee.deleteMany({ where: { id: feeId, listingId } });
  if (!r.count) throw new NotFoundError();
  await audit({ action: "listings.fee_delete", actorId: ctx.userId, companyId: ctx.companyId, targetType: "listing", targetId: listingId, propertyId: l.propertyId, meta: { feeId }, ip });
}

export const taxInput = z
  .object({
    name: reqText(80, "Enter a name."),
    jurisdiction: optText(80),
    registrationNo: optText(60),
    rate: percent(1, 5000, null).refine((v) => v !== null, "Enter the tax rate."),
    inclusive: yesNo,
    isActive: yesNo,
  })
  .strict();

export async function saveTax(ctx: StaffContext, listingId: string, taxId: string | null, input: z.input<typeof taxInput>, ip?: string) {
  const d = taxInput.parse(input);
  const l = await manageListing(ctx, listingId, "rates.manage");
  const data = { name: d.name, jurisdiction: d.jurisdiction, registrationNo: d.registrationNo, rateBps: d.rate!, inclusive: d.inclusive, isActive: d.isActive };
  if (taxId) {
    const t = await scopedDb(ctx).taxRule.findFirst({ where: { id: taxId, listingId }, select: { id: true } });
    if (!t) throw new NotFoundError();
    await scopedDb(ctx).taxRule.update({ where: { id: taxId }, data });
  } else {
    await scopedDb(ctx).listing.update({ where: { id: listingId }, data: { taxRules: { create: data } } });
  }
  await audit({ action: taxId ? "listings.tax_update" : "listings.tax_create", actorId: ctx.userId, companyId: ctx.companyId, targetType: "listing", targetId: listingId, propertyId: l.propertyId, meta: data, ip });
}

export async function deleteTax(ctx: StaffContext, listingId: string, taxId: string, ip?: string) {
  const l = await manageListing(ctx, listingId, "rates.manage");
  const r = await scopedDb(ctx).taxRule.deleteMany({ where: { id: taxId, listingId } });
  if (!r.count) throw new NotFoundError();
  await audit({ action: "listings.tax_delete", actorId: ctx.userId, companyId: ctx.companyId, targetType: "listing", targetId: listingId, propertyId: l.propertyId, meta: { taxId }, ip });
}

// ───────────────────────── Price check ─────────────────────────

const priceInput = z
  .object({
    checkIn: z.string().refine(isISODate, "Pick a check-in date."),
    checkOut: z.string().refine(isISODate, "Pick a check-out date."),
    guests: wholeNumber(1, 50, "the number of guests"),
    pets: wholeNumber(0, 10, "the number of pets").default(0),
  })
  .strict();

/** Everything the pricing engine needs for one listing (also used by quotes later). */
export async function pricingConfig(ctx: StaffContext, listingId: string) {
  const l = await scopedDb(ctx).listing.findFirst({
    where: { id: listingId, deletedAt: null },
    include: {
      unit: { select: { capacity: true } },
      ratePlans: { select: { ...planSelect, seasons: { where: { isActive: true } } } },
      fees: { where: { isActive: true } },
      taxRules: { where: { isActive: true } },
    },
  });
  if (!l) throw new NotFoundError();
  const pricing = effectivePricing(l, l.ratePlans);
  const plan = l.ratePlans.find((p) => p.id === pricing.plan?.id);
  return {
    listing: l,
    pricing,
    input: {
      baseNightlyCents: pricing.baseNightlyCents,
      minStay: pricing.minStay,
      maxStay: pricing.maxStay,
      weeklyDiscountBps: pricing.weeklyDiscountBps,
      monthlyDiscountBps: pricing.monthlyDiscountBps,
      maxGuests: l.unit.capacity ?? 1,
      securityDepositCents: l.securityDepositCents,
      seasons: (plan?.seasons ?? []).map((s) => ({ ...s, startDate: fromDb(s.startDate), endDate: fromDb(s.endDate) })),
      fees: l.fees,
      taxes: l.taxRules,
    },
  };
}

/** "What would these dates cost?" on the listing page. Rules on dates (notice, window) come with quotes. */
export async function checkPrice(ctx: StaffContext, listingId: string, input: z.input<typeof priceInput>) {
  authorize(ctx, "rates.view");
  const d = priceInput.parse(input);
  const { input: cfg } = await pricingConfig(ctx, listingId);
  try {
    return quoteStay({ ...cfg, checkIn: d.checkIn, checkOut: d.checkOut, guests: d.guests, pets: d.pets });
  } catch (e) {
    if (e instanceof PricingError) throw new ValidationError(e.message);
    throw e;
  }
}

// ───────────────────────── Booking page on the unit (D-085) ─────────────────────────


const label = z.string().trim().min(1).max(80);
const optDollars = z
  .union([z.string(), z.number()])
  .optional()
  .nullable()
  .transform((v, c) => {
    if (v == null || String(v).trim() === "") return null;
    const cents = parseDollars(v);
    if (cents === null || cents < 0) {
      c.addIssue({ code: "custom", message: "Enter an amount of $0 or more, or leave it blank." });
      return z.NEVER;
    }
    return cents;
  });

export const bookingPageInput = z
  .object({
    subtitle: optText(160),
    description: optText(8000),
    bedrooms: z
      .array(z.object({ name: z.string().trim().min(1, "Name each bedroom.").max(40), beds: z.array(z.enum(BED_TYPES)).min(1, "Add at least one bed.").max(6) }).strict())
      .max(12, "Up to 12 bedrooms.")
      .default([]),
    amenities: z.array(label).max(80).default([]),
    activities: z.array(label).max(80).default([]),
    features: z.array(label).max(40).default([]),
    houseRules: lines(30, 300),
    additionalInfo: optText(3000),
    petsAllowed: yesNo,
    checkInTime: timeOfDay,
    checkOutTime: timeOfDay,
    securityDeposit: dollarsToCents(),
    petDeposit: optDollars,
    shortStayDeposit: optDollars,
    cancellationPolicyId: optText(50),
    contactName: optText(80),
    contactEmail: z
      .string()
      .trim()
      .max(160)
      .optional()
      .nullable()
      .transform((v) => v || null)
      .refine((v) => v === null || z.email().safeParse(v).success, "Enter an email like name@example.com."),
    contactPhone: optText(30),
  })
  .strict();

export type BookingPageInput = z.input<typeof bookingPageInput>;

const dedupe = (xs: string[]) => [...new Set(xs)];

async function bookingUnit(ctx: StaffContext, unitId: string) {
  const unit = await scopedDb(ctx).unit.findFirst({
    where: { id: unitId, deletedAt: null },
    select: { id: true, name: true, kind: true, propertyId: true, property: { select: { name: true } } },
  });
  if (!unit) throw new NotFoundError();
  if (unit.kind === "long_term") throw new ValidationError("Only short-term units (or ones that are both) have a booking page.");
  return unit;
}

const currentListing = (unitId: string) => ({ unitId, deletedAt: null, status: { not: "archived" as const } });

/** The unit's Booking site tab: its booking page, or null before the first save. */
export async function getBookingPage(ctx: StaffContext, unitId: string) {
  authorize(ctx, "listings.view");
  const unit = await bookingUnit(ctx, unitId);
  const [l, policies] = await Promise.all([
    scopedDb(ctx).listing.findFirst({
      where: currentListing(unitId),
      include: {
        fees: { orderBy: { createdAt: "asc" } },
        taxRules: { orderBy: { createdAt: "asc" } },
        photos: { orderBy: { position: "asc" }, select: { id: true, caption: true, position: true, file: { select: { originalName: true } } } },
      },
    }),
    scopedDb(ctx).cancellationPolicy.findMany({ where: { isActive: true }, select: { id: true, name: true, summary: true }, orderBy: { name: "asc" } }),
  ]);
  return { unit, listing: l, policies, bedrooms: (l?.bedroomDetails ?? []) as Bedroom[] };
}

export type BookingPage = Awaited<ReturnType<typeof getBookingPage>>;

/** Save the Booking site tab. The first save creates the page (hidden from guests). */
export async function saveBookingPage(ctx: StaffContext, unitId: string, input: BookingPageInput, ip?: string) {
  const d = bookingPageInput.parse(input);
  const unit = await bookingUnit(ctx, unitId);
  authorize(ctx, "listings.manage", { propertyId: unit.propertyId });
  await checkPolicy(ctx, d.cancellationPolicyId);
  const data = {
    title: unit.name,
    subtitle: d.subtitle,
    description: d.description,
    bedroomDetails: d.bedrooms,
    amenities: dedupe(d.amenities),
    activities: dedupe(d.activities),
    features: dedupe(d.features),
    houseRules: d.houseRules,
    additionalInfo: d.additionalInfo,
    petsAllowed: d.petsAllowed,
    checkInTime: d.checkInTime,
    checkOutTime: d.checkOutTime,
    securityDepositCents: d.securityDeposit,
    petDepositCents: d.petDeposit,
    shortStayDepositCents: d.shortStayDeposit,
    cancellationPolicyId: d.cancellationPolicyId,
    contactName: d.contactName,
    contactEmail: d.contactEmail,
    contactPhone: d.contactPhone,
  };
  const existing = await scopedDb(ctx).listing.findFirst({ where: currentListing(unitId), select: { id: true } });
  let listingId = existing?.id;
  if (existing) {
    await scopedDb(ctx).listing.update({ where: { id: existing.id }, data });
  } else {
    try {
      listingId = (
        await scopedDb(ctx).listing.create({
          data: { ...data, companyId: ctx.companyId, propertyId: unit.propertyId, unitId, slug: await uniqueSlug(ctx, `${unit.property.name} ${unit.name}`), bookingMode: "request", minStay: 1, advanceNoticeHours: 0, bookingWindowDays: 730 },
          select: { id: true },
        })
      ).id;
    } catch (e) {
      if (isUnique(e, "listing_one_per_unit")) throw new ValidationError("Someone else just set up this unit's booking page. Reload the page.");
      throw e;
    }
  }
  await audit({ action: existing ? "listings.update" : "listings.create", actorId: ctx.userId, companyId: ctx.companyId, targetType: "listing", targetId: listingId!, propertyId: unit.propertyId, meta: { unitId }, ip });
  return listingId!;
}

/** "Show on booking site" on or off. */
export async function setBookingVisible(ctx: StaffContext, unitId: string, visible: boolean, ip?: string) {
  const unit = await bookingUnit(ctx, unitId);
  authorize(ctx, "listings.manage", { propertyId: unit.propertyId });
  const l = await scopedDb(ctx).listing.findFirst({ where: currentListing(unitId), select: { id: true, status: true } });
  if (!l) throw new ValidationError("Save the booking page first.");
  await scopedDb(ctx).listing.update({ where: { id: l.id }, data: visible ? { status: "published", publishedAt: new Date() } : { status: "draft" } });
  await audit({ action: visible ? "listings.publish" : "listings.unpublish", actorId: ctx.userId, companyId: ctx.companyId, targetType: "listing", targetId: l.id, propertyId: unit.propertyId, ip });
}

// ───────────────────────── Photos ─────────────────────────

const MAX_PHOTOS = 40;

async function pageForPhotos(ctx: StaffContext, unitId: string) {
  const unit = await bookingUnit(ctx, unitId);
  authorize(ctx, "listings.manage", { propertyId: unit.propertyId });
  const l = await scopedDb(ctx).listing.findFirst({ where: currentListing(unitId), select: { id: true, _count: { select: { photos: true } } } });
  if (!l) throw new ValidationError("Save the booking page first, then add photos.");
  return { unit, listing: l };
}

/** Add photos to the end of the slider. */
export async function addPhotos(ctx: StaffContext, unitId: string, files: FormDataEntryValue[], ip?: string) {
  const { unit, listing } = await pageForPhotos(ctx, unitId);
  if (!files.length) throw new ValidationError("Choose at least one photo.", "photos");
  if (listing._count.photos + files.length > MAX_PHOTOS) throw new ValidationError(`A unit can have up to ${MAX_PHOTOS} photos.`, "photos");
  const ups = [];
  for (const f of files) ups.push(await readPhoto(f));
  const last = await scopedDb(ctx).listingPhoto.findFirst({ where: { listingId: listing.id }, orderBy: { position: "desc" }, select: { position: true } });
  let position = (last?.position ?? -1) + 1;
  for (const up of ups) {
    const file = await saveUpload(scopedDb(ctx), ctx.companyId, up, { userId: ctx.userId });
    await scopedDb(ctx).listing.update({ where: { id: listing.id }, data: { photos: { create: { fileId: file.id, position: position++ } } } });
  }
  await audit({ action: "listings.photos_add", actorId: ctx.userId, companyId: ctx.companyId, targetType: "listing", targetId: listing.id, propertyId: unit.propertyId, meta: { count: ups.length }, ip });
}

const photoOp = z.object({ op: z.enum(["first", "up", "down", "delete"]) }).strict();

/** Reorder or remove one photo. The first photo is the cover on the guest site. */
export async function changePhoto(ctx: StaffContext, unitId: string, photoId: string, input: z.input<typeof photoOp>, ip?: string) {
  const { op } = photoOp.parse(input);
  const { unit, listing } = await pageForPhotos(ctx, unitId);
  const photos = await scopedDb(ctx).listingPhoto.findMany({ where: { listingId: listing.id }, orderBy: { position: "asc" }, select: { id: true, fileId: true } });
  const i = photos.findIndex((p) => p.id === photoId);
  if (i < 0) throw new NotFoundError();
  const order = photos.map((p) => p.id);
  if (op === "delete") order.splice(i, 1);
  else {
    order.splice(i, 1);
    order.splice(op === "first" ? 0 : op === "up" ? Math.max(0, i - 1) : Math.min(order.length, i + 1), 0, photoId);
  }
  await scopedDb(ctx).$transaction(async (tx) => {
    if (op === "delete") await tx.listingPhoto.delete({ where: { id: photoId } });
    for (const [position, id] of order.entries()) await tx.listingPhoto.update({ where: { id }, data: { position } });
  });
  if (op === "delete") {
    // The file belonged to this photo only: remove it too.
    const f = await db.storedFile.delete({ where: { id: photos[i].fileId }, select: { storageKey: true } }).catch(() => null);
    if (f) await storage().delete(f.storageKey).catch(() => {});
  }
  await audit({ action: op === "delete" ? "listings.photo_delete" : "listings.photo_move", actorId: ctx.userId, companyId: ctx.companyId, targetType: "listing", targetId: listing.id, propertyId: unit.propertyId, meta: { photoId, op }, ip });
}

/**
 * A photo's bytes. Photos of a page shown on the booking site are public; others only
 * for staff who can see the unit.
 */
export async function photoBytes(photoId: string, ctx: StaffContext | null) {
  const p = await db.listingPhoto.findFirst({
    where: { id: photoId, listing: { deletedAt: null } },
    select: { file: { select: { storageKey: true, mimeType: true } }, listing: { select: { status: true, propertyId: true, companyId: true } } },
  });
  if (!p) return null;
  const isPublic = p.listing.status === "published";
  if (!isPublic && !(ctx && ctx.companyId === p.listing.companyId && can(ctx, "listings.view") && canProperty(ctx, p.listing.propertyId))) return null;
  const bytes = await storage().get(p.file.storageKey);
  return bytes ? { bytes, mimeType: p.file.mimeType, isPublic } : null;
}

/** Booking Site page (D-085): every short-term unit and whether guests can see it. */
export async function bookingSiteUnits(ctx: StaffContext, propertyId?: string | null) {
  authorize(ctx, "listings.view", { propertyId });
  const units = await scopedDb(ctx).unit.findMany({
    where: { kind: { in: ["short_term", "both"] }, deletedAt: null, ...(propertyId ? { propertyId } : {}) },
    select: {
      id: true,
      name: true,
      capacity: true,
      bedrooms: true,
      property: { select: { id: true, name: true } },
      listings: { where: { deletedAt: null, status: { not: "archived" } }, select: { id: true, slug: true, status: true, _count: { select: { photos: true } } } },
    },
    orderBy: [{ property: { name: "asc" } }, { name: "asc" }],
  });
  return units.map((u) => {
    const l = u.listings[0] ?? null;
    return { id: u.id, name: u.name, capacity: u.capacity, bedrooms: u.bedrooms, property: u.property, page: l && { slug: l.slug, live: l.status === "published", photos: l._count.photos } };
  });
}

/** Old listing links (/st/listings/:id) now open the unit's Booking Site tab. */
export async function listingUnitHref(ctx: StaffContext, listingId: string) {
  authorize(ctx, "listings.view");
  const l = await scopedDb(ctx).listing.findFirst({ where: { id: listingId }, select: { unitId: true, propertyId: true } });
  if (!l) throw new NotFoundError();
  return `/lt/properties/${l.propertyId}/units/${l.unitId}/booking`;
}
