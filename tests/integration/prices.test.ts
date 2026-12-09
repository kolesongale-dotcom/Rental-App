/**
 * D-085 step 2: prices are date ranges with a total, plus optional nightly/monthly prices,
 * and a changeover rule limits which stays guests can ask for.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addDays, todayIn, type ISODate } from "@/lib/dates";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { weekdayOf } from "@/lib/stays/range-pricing";
import { checkPrice, saveBookingPage, setBookingVisible } from "@/server/st/listings";
import { deletePriceRanges, fillPriceRanges, getPrices, pricesOverview, savePriceRange, savePriceSettings } from "@/server/st/prices";
import { getPublicListing, requestQuote, searchUnits } from "@/server/stay/site";
import { ValidationError } from "@/server/errors";
import { buildWorld, signIn } from "../support/fixtures";

let w: Awaited<ReturnType<typeof buildWorld>>;
let owner: StaffContext;
let managerA: StaffContext;
let unit: string;
let listingId: string;
let slug: string;
const today = todayIn("America/New_York");
/** The first Saturday at least `weeks` weeks from today. */
const saturday = (weeks: number): ISODate => {
  let d = addDays(today, weeks * 7);
  while (weekdayOf(d) !== 6) d = addDays(d, 1);
  return d;
};
const s1 = saturday(6);

beforeAll(async () => {
  w = await buildWorld();
  ({ ctx: owner } = await signIn(w.owner.id));
  ({ ctx: managerA } = await signIn(w.managerA.id));
  unit = (await db.unit.create({ data: { propertyId: w.propA.id, name: "Beach Condo", slug: "beach-condo", kind: "short_term", capacity: 8 } })).id;
});

describe("prices on a unit", () => {
  it("need the booking page first", async () => {
    await expect(savePriceSettings(managerA, unit, { nightly: "", monthly: "" })).rejects.toThrow(/Booking Site tab first/);
    expect((await getPrices(managerA, unit)).listing).toBeNull();
    listingId = await saveBookingPage(managerA, unit, { checkInTime: "15:00", checkOutTime: "10:00", houseRules: "", securityDeposit: "250", petDeposit: "500", shortStayDeposit: "150", petsAllowed: true });
    await setBookingVisible(managerA, unit, true);
    slug = (await db.listing.findUniqueOrThrow({ where: { id: listingId } })).slug;
  });

  it("dates without any price are 'to be confirmed', and can still be requested", async () => {
    const q = await checkPrice(managerA, listingId, { checkIn: s1, checkOut: addDays(s1, 7), guests: 2 });
    expect(q.priceToConfirm).toBe(true);
    expect(q.lodgingCents).toBe(0);
    await expect(requestQuote(slug, { checkIn: s1, checkOut: addDays(s1, 7), adults: 2 }, "10.0.0.1")).resolves.toHaveProperty("token");
  });

  it("fill weeks adds Saturday weeks; overlapping weeks are skipped unless replaced", async () => {
    const r = await fillPriceRanges(managerA, unit, { from: s1, until: addDays(s1, 28), checkInWeekday: 6, checkOutWeekday: 6, total: "2750" });
    expect(r).toEqual({ added: 4, skipped: 0, replaced: 0 });
    const again = await fillPriceRanges(managerA, unit, { from: s1, until: addDays(s1, 35), checkInWeekday: 6, checkOutWeekday: 6, total: "2500" });
    expect(again).toEqual({ added: 1, skipped: 4, replaced: 0 });
    const replaced = await fillPriceRanges(managerA, unit, { from: s1, until: addDays(s1, 14), checkInWeekday: 6, checkOutWeekday: 6, total: "3000", replace: true });
    expect(replaced).toEqual({ added: 2, skipped: 0, replaced: 2 });
    const p = await getPrices(managerA, unit);
    expect(p.ranges.map((x) => x.totalCents)).toEqual([300000, 300000, 275000, 275000, 250000]);
  });

  it("refuses a range that overlaps another, and edits or removes one", async () => {
    await expect(savePriceRange(managerA, unit, null, { checkIn: addDays(s1, 3), checkOut: addDays(s1, 10), total: "100" })).rejects.toThrow(/overlap another price/);
    await expect(savePriceRange(managerA, unit, null, { checkIn: addDays(s1, 10), checkOut: addDays(s1, 3), total: "100" })).rejects.toThrow();
    const [first] = (await getPrices(managerA, unit)).ranges;
    await savePriceRange(managerA, unit, first.id, { checkIn: first.startDate, checkOut: first.endDate, total: "3100" });
    expect((await db.stayPrice.findUniqueOrThrow({ where: { id: first.id } })).totalCents).toBe(310000);
    const last = (await getPrices(managerA, unit)).ranges.at(-1)!;
    expect(await deletePriceRanges(managerA, unit, [last.id])).toBe(1);
  });

  it("a stay of whole weeks costs their totals; the deposit depends on pets and length", async () => {
    const q = await checkPrice(managerA, listingId, { checkIn: s1, checkOut: addDays(s1, 14), guests: 4 });
    expect(q.lodgingCents).toBe(310000 + 300000);
    expect(q.approx).toBe(false);
    expect(q.depositCents).toBe(25000);
    expect((await checkPrice(managerA, listingId, { checkIn: s1, checkOut: addDays(s1, 7), guests: 4, pets: 1 })).depositCents).toBe(50000);
    const short = await checkPrice(managerA, listingId, { checkIn: addDays(s1, 1), checkOut: addDays(s1, 3), guests: 2 });
    expect(short.depositCents).toBe(15000);
    expect(short.approx).toBe(true); // part of a week, pro-rated
  });

  it("the changeover rule stops guests asking for other days, but not staff", async () => {
    await savePriceSettings(managerA, unit, { nightly: "200", monthly: "", changeoverOn: true, checkInWeekday: 6, checkOutWeekday: 6, changeoverFrom: null, changeoverTo: null });
    await expect(requestQuote(slug, { checkIn: addDays(s1, 1), checkOut: addDays(s1, 8), adults: 2 }, "10.0.0.2")).rejects.toThrow(/Saturday to Saturday/);
    await expect(requestQuote(slug, { checkIn: addDays(s1, 14), checkOut: addDays(s1, 21), adults: 2 }, "10.0.0.2")).resolves.toHaveProperty("token");
    // Staff price checks aren't held to it.
    expect((await checkPrice(managerA, listingId, { checkIn: addDays(s1, 1), checkOut: addDays(s1, 3), guests: 2 })).priceToConfirm).toBe(false);
    await expect(savePriceSettings(managerA, unit, { nightly: "", monthly: "", changeoverOn: true, checkInWeekday: null, checkOutWeekday: 6 })).rejects.toThrow();
    await expect(savePriceSettings(managerA, unit, { nightly: "", monthly: "", changeoverOn: true, checkInWeekday: 6, checkOutWeekday: 6, changeoverFrom: "06-01", changeoverTo: null })).rejects.toThrow();
  });

  it("guests can't bring pets where they aren't allowed", async () => {
    await saveBookingPage(managerA, unit, { checkInTime: "15:00", checkOutTime: "10:00", houseRules: "", petsAllowed: false });
    await expect(requestQuote(slug, { checkIn: addDays(s1, 14), checkOut: addDays(s1, 21), adults: 2, pets: 1 }, "10.0.0.3")).rejects.toBeInstanceOf(ValidationError);
  });

  it("stays inside the manager's properties and shows on the Prices overview", async () => {
    const other = (await db.unit.create({ data: { propertyId: w.propB.id, name: "B condo", slug: "b-condo", kind: "short_term", capacity: 2 } })).id;
    await expect(getPrices(managerA, other)).rejects.toBeInstanceOf(NotFoundError);
    await expect(fillPriceRanges(managerA, other, { from: s1, until: addDays(s1, 7), checkInWeekday: 6, checkOutWeekday: 6, total: "1" })).rejects.toBeInstanceOf(NotFoundError);
    const rows = await pricesOverview(managerA);
    expect(rows.map((r) => r.id)).toEqual([unit]);
    expect(rows[0]).toMatchObject({ setUp: true, nightlyCents: 20000, changeover: "Saturday to Saturday, all year" });
    expect(rows[0].upcoming).toBe(4);
    expect((await pricesOverview(owner)).find((r) => r.id === other)?.setUp).toBe(false);
  });
});

describe("booking site search and unit page (D-085 steps 3–4)", () => {
  it("lists the unit with its cheapest night, pets and photo-less card", async () => {
    const site = await searchUnits({});
    const u = site.units.find((x) => x.slug === slug)!;
    expect(u).toMatchObject({ title: "Beach Condo", sleeps: 8, pets: false, photoId: null, price: null });
    expect(u.fromCents).toBe(20000); // nightly 200 beats ~$443/night weeks
  });

  it("hides units that are too small or booked for the dates, and prices the rest", async () => {
    expect((await searchUnits({ adults: "6", children: "3" })).units.find((x) => x.slug === slug)).toBeUndefined();
    const free = await searchUnits({ checkIn: addDays(s1, 21), checkOut: addDays(s1, 28), adults: "2" });
    expect(free.search?.dated).toBe(true);
    expect(free.units.find((x) => x.slug === slug)?.price).toMatchObject({ totalCents: 275000, toConfirm: false });
    // A held stay hides the unit for overlapping dates.
    await db.calendarBlock.create({ data: { companyId: w.company.id, unitId: unit, propertyId: w.propA.id, reason: "owner_block", startDate: new Date(`${addDays(s1, 21)}T00:00:00Z`), endDate: new Date(`${addDays(s1, 24)}T00:00:00Z`), status: "active" } });
    expect((await searchUnits({ checkIn: addDays(s1, 22), checkOut: addDays(s1, 26) })).units.find((x) => x.slug === slug)).toBeUndefined();
    // Bad or past dates are ignored, not an error.
    expect((await searchUnits({ checkIn: "2001-01-01", checkOut: "nonsense" })).search?.dated).toBe(false);
  });

  it("the unit page lists periods as priced or reserved, with Prev/Next and other units", async () => {
    const page = (await getPublicListing(slug))!;
    expect(page.ranges.find((r) => r.startDate === addDays(s1, 21))?.reserved).toBe(true);
    expect(page.ranges.find((r) => r.startDate === s1)?.reserved).toBe(false);
    expect(page.held).toContainEqual({ start: addDays(s1, 21), end: addDays(s1, 24) });
    expect(page.listing.pin).toBeNull(); // no map lookups in tests
    expect(page.nav.index).toBeGreaterThan(0);
    expect(page.listing).not.toHaveProperty("unitId");
    expect(page.others.every((o) => o.id !== listingId)).toBe(true);
  });
});
