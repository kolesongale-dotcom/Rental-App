import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { authorize, can } from "@/lib/permissions/authorize";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import { addDays, fromDb, isISODate, toDb, type ISODate } from "@/lib/dates";
import { nightsBetween } from "@/lib/stays/pricing";
import { changeoverText, fillRanges } from "@/lib/stays/range-pricing";
import { companyToday } from "../company";
import { ValidationError } from "../errors";
import { dollarsToCents, yesNo } from "./common";

/**
 * Prices on a unit (D-085 step 2): date ranges with a total, plus optional nightly and monthly
 * prices for dates without a range, and the changeover rule (which days stays run).
 */

const date = (msg: string) => z.string().refine(isISODate, msg);
const weekday = z.coerce.number().int().min(0).max(6);
const monthDay = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((v) => v || null)
  .refine((v) => v === null || /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v), "Pick a date.");

async function pageOf(ctx: StaffContext, unitId: string, manage: boolean) {
  const unit = await scopedDb(ctx).unit.findFirst({ where: { id: unitId, deletedAt: null }, select: { id: true, name: true, kind: true, propertyId: true } });
  if (!unit) throw new NotFoundError();
  if (manage) authorize(ctx, "rates.manage", { propertyId: unit.propertyId });
  const listing = await scopedDb(ctx).listing.findFirst({ where: { unitId, deletedAt: null, status: { not: "archived" } } });
  return { unit, listing };
}

async function requirePage(ctx: StaffContext, unitId: string) {
  const p = await pageOf(ctx, unitId, true);
  if (!p.listing) throw new ValidationError("Save the unit's Booking Site tab first, then set prices.");
  return { unit: p.unit, listing: p.listing };
}

/** The Prices tab: settings, every range from a year back, and which ones are booked. */
export async function getPrices(ctx: StaffContext, unitId: string) {
  authorize(ctx, "rates.view");
  const { unit, listing: l } = await pageOf(ctx, unitId, false);
  const today = await companyToday(ctx.companyId);
  if (!l) return { unit, listing: null, today, ranges: [], changeover: null };
  const [ranges, blocks] = await Promise.all([
    scopedDb(ctx).stayPrice.findMany({ where: { listingId: l.id, endDate: { gt: toDb(addDays(today, -365)) } }, orderBy: { startDate: "asc" } }),
    can(ctx, "calendar.view")
      ? scopedDb(ctx).calendarBlock.findMany({ where: { unitId, status: "active", endDate: { gt: toDb(addDays(today, -365)) } }, select: { startDate: true, endDate: true, reason: true } })
      : Promise.resolve([]),
  ]);
  const held = blocks.map((b) => ({ start: fromDb(b.startDate), end: fromDb(b.endDate), reason: b.reason }));
  return {
    unit,
    listing: l,
    today,
    changeover: changeoverText(l),
    ranges: ranges.map((r) => {
      const startDate = fromDb(r.startDate);
      const endDate = fromDb(r.endDate);
      const clash = held.find((h) => h.start < endDate && startDate < h.end);
      return { id: r.id, startDate, endDate, nights: nightsBetween(startDate, endDate), totalCents: r.totalCents, booked: clash ? (clash.reason === "reservation" || clash.reason === "quote_hold" ? "Reserved" : clash.reason === "lease" ? "Leased" : "Blocked") : null, past: endDate <= today };
    }),
  };
}

export const priceSettingsInput = z
  .object({
    nightly: dollarsToCents(),
    monthly: dollarsToCents(),
    changeoverOn: yesNo,
    checkInWeekday: weekday.optional().nullable(),
    checkOutWeekday: weekday.optional().nullable(),
    changeoverFrom: monthDay,
    changeoverTo: monthDay,
  })
  .strict()
  .superRefine((v, c) => {
    if (v.changeoverOn && v.checkInWeekday == null) c.addIssue({ code: "custom", path: ["checkInWeekday"], message: "Pick the check-in day." });
    if (v.changeoverOn && v.checkOutWeekday == null) c.addIssue({ code: "custom", path: ["checkOutWeekday"], message: "Pick the check-out day." });
    if (!!v.changeoverFrom !== !!v.changeoverTo) c.addIssue({ code: "custom", path: [v.changeoverFrom ? "changeoverTo" : "changeoverFrom"], message: "Pick both dates, or neither for all year." });
  });

export async function savePriceSettings(ctx: StaffContext, unitId: string, input: z.input<typeof priceSettingsInput>, ip?: string) {
  const d = priceSettingsInput.parse(input);
  const { unit, listing } = await requirePage(ctx, unitId);
  const data = {
    baseNightlyCents: d.nightly,
    monthlyCents: d.monthly || null,
    changeoverOn: d.changeoverOn,
    checkInWeekday: d.checkInWeekday ?? null,
    checkOutWeekday: d.checkOutWeekday ?? null,
    changeoverFrom: d.changeoverFrom,
    changeoverTo: d.changeoverTo,
  };
  await scopedDb(ctx).listing.update({ where: { id: listing.id }, data });
  await audit({ action: "prices.settings", actorId: ctx.userId, companyId: ctx.companyId, targetType: "listing", targetId: listing.id, propertyId: unit.propertyId, meta: data, ip });
}

export const rangeInput = z
  .object({ checkIn: date("Pick a check-in date."), checkOut: date("Pick a check-out date."), total: dollarsToCents({ required: true, label: "the price for these dates" }) })
  .strict()
  .superRefine((v, c) => {
    if (isISODate(v.checkIn) && isISODate(v.checkOut) && v.checkOut <= v.checkIn) c.addIssue({ code: "custom", path: ["checkOut"], message: "Check-out must be after check-in." });
    else if (isISODate(v.checkIn) && isISODate(v.checkOut) && nightsBetween(v.checkIn, v.checkOut) > 365) c.addIssue({ code: "custom", path: ["checkOut"], message: "A price can cover at most 365 nights." });
  });

const overlaps = (e: unknown) => {
  const t = e instanceof Error ? `${e.message} ${JSON.stringify(e)}` : String(e);
  return t.includes("stay_price_no_overlap") || t.includes("23P01");
};

/** Add or change one price range. Ranges on a unit never share a night. */
export async function savePriceRange(ctx: StaffContext, unitId: string, rangeId: string | null, input: z.input<typeof rangeInput>, ip?: string) {
  const d = rangeInput.parse(input);
  const { unit, listing } = await requirePage(ctx, unitId);
  const data = { startDate: toDb(d.checkIn), endDate: toDb(d.checkOut), totalCents: d.total };
  try {
    if (rangeId) {
      const r = await scopedDb(ctx).stayPrice.findFirst({ where: { id: rangeId, listingId: listing.id }, select: { id: true } });
      if (!r) throw new NotFoundError();
      await scopedDb(ctx).stayPrice.update({ where: { id: rangeId }, data });
    } else {
      await scopedDb(ctx).listing.update({ where: { id: listing.id }, data: { stayPrices: { create: data } } });
    }
  } catch (e) {
    if (overlaps(e)) throw new ValidationError("These dates overlap another price. Change or remove that one first.", "checkIn");
    throw e;
  }
  await audit({ action: rangeId ? "prices.range_update" : "prices.range_create", actorId: ctx.userId, companyId: ctx.companyId, targetType: "listing", targetId: listing.id, propertyId: unit.propertyId, meta: { ...d }, ip });
}

export async function deletePriceRanges(ctx: StaffContext, unitId: string, rangeIds: string[], ip?: string) {
  const ids = z.array(z.string().min(1).max(50)).min(1).max(400).parse(rangeIds);
  const { unit, listing } = await requirePage(ctx, unitId);
  const r = await scopedDb(ctx).stayPrice.deleteMany({ where: { id: { in: ids }, listingId: listing.id } });
  if (!r.count) throw new NotFoundError();
  await audit({ action: "prices.range_delete", actorId: ctx.userId, companyId: ctx.companyId, targetType: "listing", targetId: listing.id, propertyId: unit.propertyId, meta: { count: r.count }, ip });
  return r.count;
}

export const fillInput = z
  .object({
    from: date("Pick the first check-in date."),
    until: date("Pick the last check-out date."),
    checkInWeekday: weekday,
    checkOutWeekday: weekday,
    total: dollarsToCents({ required: true, label: "the price for each stay" }),
    replace: yesNo,
  })
  .strict()
  .superRefine((v, c) => {
    if (isISODate(v.from) && isISODate(v.until) && v.until <= v.from) c.addIssue({ code: "custom", path: ["until"], message: "The last check-out must be after the first check-in." });
  });

/**
 * "Fill weeks": one range per stay from the first check-in to the last check-out, all at the
 * same price. Ranges that would overlap existing prices are skipped, or those prices are
 * replaced when `replace` is on.
 */
export async function fillPriceRanges(ctx: StaffContext, unitId: string, input: z.input<typeof fillInput>, ip?: string) {
  const d = fillInput.parse(input);
  const { unit, listing } = await requirePage(ctx, unitId);
  const wanted = fillRanges({ from: d.from, until: d.until, inDay: d.checkInWeekday, outDay: d.checkOutWeekday });
  if (!wanted.length) throw new ValidationError("No full stay fits between those dates. Pick a later last check-out.", "until");
  const first = wanted[0].startDate;
  const last = wanted[wanted.length - 1].endDate;
  const result = await scopedDb(ctx).$transaction(async (tx) => {
    const existing = await tx.stayPrice.findMany({ where: { listingId: listing.id, startDate: { lt: toDb(last) }, endDate: { gt: toDb(first) } }, select: { id: true, startDate: true, endDate: true } });
    let replaced = 0;
    if (d.replace && existing.length) replaced = (await tx.stayPrice.deleteMany({ where: { id: { in: existing.map((e) => e.id) } } })).count;
    const keep = d.replace ? [] : existing.map((e) => ({ start: fromDb(e.startDate), end: fromDb(e.endDate) }));
    const add = wanted.filter((w) => !keep.some((k) => k.start < w.endDate && w.startDate < k.end));
    if (add.length) await tx.listing.update({ where: { id: listing.id }, data: { stayPrices: { create: add.map((w) => ({ startDate: toDb(w.startDate), endDate: toDb(w.endDate), totalCents: d.total })) } } });
    return { added: add.length, skipped: wanted.length - add.length, replaced };
  });
  await audit({ action: "prices.fill", actorId: ctx.userId, companyId: ctx.companyId, targetType: "listing", targetId: listing.id, propertyId: unit.propertyId, meta: { ...d, ...result }, ip });
  return result;
}

/** The Prices page in Short-Term: each short-term unit with its prices at a glance. */
export async function pricesOverview(ctx: StaffContext, propertyId?: string | null) {
  authorize(ctx, "rates.view", { propertyId });
  const today = await companyToday(ctx.companyId);
  const units = await scopedDb(ctx).unit.findMany({
    where: { kind: { in: ["short_term", "both"] }, deletedAt: null, ...(propertyId ? { propertyId } : {}) },
    select: {
      id: true,
      name: true,
      property: { select: { id: true, name: true } },
      listings: {
        where: { deletedAt: null, status: { not: "archived" } },
        select: {
          baseNightlyCents: true,
          monthlyCents: true,
          changeoverOn: true,
          checkInWeekday: true,
          checkOutWeekday: true,
          changeoverFrom: true,
          changeoverTo: true,
          stayPrices: { where: { endDate: { gt: toDb(today) } }, orderBy: { startDate: "desc" }, select: { endDate: true } },
        },
      },
    },
    orderBy: [{ property: { name: "asc" } }, { name: "asc" }],
  });
  return units.map((u) => {
    const l = u.listings[0];
    return {
      id: u.id,
      name: u.name,
      property: u.property,
      setUp: !!l,
      upcoming: l?.stayPrices.length ?? 0,
      pricedUntil: l?.stayPrices[0] ? (fromDb(l.stayPrices[0].endDate) as ISODate) : null,
      nightlyCents: l?.baseNightlyCents ?? 0,
      monthlyCents: l?.monthlyCents ?? null,
      changeover: l ? changeoverText(l) : null,
    };
  });
}
