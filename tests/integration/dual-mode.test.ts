/**
 * Units that are both leased and booked nightly (D-081): a lease on such a unit holds its nights
 * on the calendar, so a lease and a guest stay can never overlap, from either side. A guest may
 * check in on the lease's last day ([) ranges, no turnover gap).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addDays, fromDb, todayIn } from "@/lib/dates";
import type { StaffContext } from "@/lib/permissions/context";
import { ValidationError } from "@/server/errors";
import { createTenant } from "@/server/lt/tenants";
import { createLease, moveOutLease, renewLease, updateLease } from "@/server/lt/leases";
import { DUAL_MODE_TERMS } from "@/server/lt/lease-calendar";
import { kindChangeBlock, leasableUnits, setUnitRate, updateUnit } from "@/server/portfolio";
import { listingFormDeps } from "@/server/st/listings";
import { calendarMonth, createBlock } from "@/server/st/calendar";
import { createReservation } from "@/server/st/reservations";
import { requestQuote } from "@/server/stay/site";
import { buildWorld, signIn } from "../support/fixtures";

let w: Awaited<ReturnType<typeof buildWorld>>;
let owner: StaffContext;
const today = todayIn("America/New_York");
const day = (n: number) => addDays(today, n);
let ipN = 0;
const ip = () => `10.8.1.${++ipN % 250}`;
let tenantN = 0;
const tenant = async () => (await createTenant(owner, { firstName: "Tess", lastName: `Tenant${++tenantN}`, phone: `215-555-02${String(tenantN).padStart(2, "0")}` })).id;

async function unitWithListing(slug: string, kind: "both" | "short_term" = "both") {
  const u = await db.unit.create({ data: { propertyId: w.propA.id, name: slug, slug, kind, capacity: 4 } });
  const l = await db.listing.create({
    data: { companyId: w.company.id, propertyId: w.propA.id, unitId: u.id, title: slug, slug, status: "published", bookingMode: "instant", minStay: 1, advanceNoticeHours: 0, baseNightlyCents: 15_000 },
  });
  return { unitId: u.id, listingId: l.id };
}
const stay = (listingId: string, checkIn: string, checkOut: string, email: string) =>
  createReservation(owner, { listingId, checkIn, checkOut, adults: "2", firstName: "Gus", lastName: "Guest", email, sendEmail: false });
const leaseBlocks = (leaseId: string) => db.calendarBlock.findMany({ where: { leaseId }, orderBy: { createdAt: "asc" } });

let beach: { unitId: string; listingId: string };
let leaseId = "";
let leaseRef = "";

beforeAll(async () => {
  w = await buildWorld();
  ({ ctx: owner } = await signIn(w.owner.id));
  beach = await unitWithListing("beach-house");
});

describe("a unit that is both", () => {
  it("is offered for leases and for listings", async () => {
    expect((await leasableUnits(owner)).map((u) => u.id)).toContain(beach.unitId);
    expect((await listingFormDeps(owner)).units.map((u) => u.id)).toContain(beach.unitId);
  });

  it("a lease writes an active calendar block over its dates, and the listing stays published", async () => {
    const r = await createLease(owner, { unitId: beach.unitId, tenantIds: [await tenant()], startDate: today, endDate: day(60), continuesMonthToMonth: false, rent: "500", billingInterval: "week" });
    leaseId = r.leaseId;
    leaseRef = (await db.lease.findUniqueOrThrow({ where: { id: leaseId } })).reference;
    const [b] = await leaseBlocks(leaseId);
    expect(b).toMatchObject({ reason: "lease", status: "active", unitId: beach.unitId });
    expect([fromDb(b.startDate), fromDb(b.endDate)]).toEqual([today, day(60)]);
    expect((await db.listing.findUniqueOrThrow({ where: { id: beach.listingId } })).status).toBe("published");
  });

  it("a guest booking inside the lease is refused with a readable error", async () => {
    await expect(requestQuote("beach-house", { checkIn: day(10), checkOut: day(13), adults: 2 }, ip())).rejects.toThrow(/already booked/);
    const staff = stay(beach.listingId, day(10), day(13), "inside@example.com");
    await expect(staff).rejects.toBeInstanceOf(ValidationError);
    await expect(staff).rejects.toThrow(new RegExp(`overlap lease ${leaseRef}`));
  });

  it("a stay may check in on the lease's end date", async () => {
    const r = await stay(beach.listingId, day(60), day(62), "handover@example.com");
    expect((await db.reservation.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("confirmed");
  });

  it("changing the lease end date moves its block, and can't run into a stay", async () => {
    // Weekly rent: the last period starts on day 56, so the lease can end that day.
    await updateLease(owner, leaseId, { endDate: day(56), continuesMonthToMonth: false });
    const [b] = await leaseBlocks(leaseId);
    expect(fromDb(b.endDate)).toBe(day(56));
    await expect(updateLease(owner, leaseId, { endDate: day(61), continuesMonthToMonth: false })).rejects.toThrow(/overlap a guest stay/);
    expect(fromDb((await leaseBlocks(leaseId))[0].endDate)).toBe(day(56));
    expect(fromDb((await db.lease.findUniqueOrThrow({ where: { id: leaseId } })).endDate)).toBe(day(56));
  });

  it("move-out releases the block and the nights can be booked", async () => {
    await moveOutLease(owner, leaseId, { moveOutDate: today });
    const [b] = await leaseBlocks(leaseId);
    expect(b.status).toBe("released");
    expect(b.releasedAt).not.toBeNull();
    const q = await requestQuote("beach-house", { checkIn: day(10), checkOut: day(13), adults: 2 }, ip());
    expect(q.token).toBeTruthy();
  });

  it("a lease overlapping a confirmed stay is refused, and nothing is written", async () => {
    const dune = await unitWithListing("dune-cottage");
    const r = await stay(dune.listingId, day(20), day(23), "dune@example.com");
    expect((await db.reservation.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("confirmed");
    const attempt = createLease(owner, { unitId: dune.unitId, tenantIds: [await tenant()], startDate: today, endDate: day(30), continuesMonthToMonth: false, rent: "1800" });
    await expect(attempt).rejects.toBeInstanceOf(ValidationError);
    await expect(attempt).rejects.toThrow(new RegExp(`overlap a guest stay \\(${r.confirmationCode}\\)`));
    expect(await db.lease.count({ where: { unitId: dune.unitId } })).toBe(0);
    expect((await db.unit.findUniqueOrThrow({ where: { id: dune.unitId } })).status).toBe("available");
  });

  it("a lease that continues month-to-month, or has no end date, is refused", async () => {
    const t = await tenant();
    await expect(createLease(owner, { unitId: beach.unitId, tenantIds: [t], startDate: day(100), endDate: day(200), continuesMonthToMonth: true, rent: "2000" })).rejects.toThrow(DUAL_MODE_TERMS);
    await expect(createLease(owner, { unitId: beach.unitId, tenantIds: [t], startDate: day(100), rent: "2000" })).rejects.toThrow(DUAL_MODE_TERMS);
  });

  it("renewal gives the new lease its own block, with no free night between the terms", async () => {
    const r = await createLease(owner, { unitId: beach.unitId, tenantIds: [await tenant()], startDate: day(100), endDate: day(130), continuesMonthToMonth: false, rent: "2000" });
    const { leaseId: next } = await renewLease(owner, r.leaseId, { rent: "2100", extensionValue: 1, extensionUnit: "months" });
    const [b] = await leaseBlocks(next);
    expect(b).toMatchObject({ reason: "lease", status: "active" });
    expect(fromDb(b.startDate)).toBe(day(130));
    await expect(requestQuote("beach-house", { checkIn: day(130), checkOut: day(131), adults: 2 }, ip())).rejects.toThrow(/already booked/);
  });
});

describe("plain long-term units", () => {
  it("write no calendar block", async () => {
    const r = await createLease(owner, { unitId: w.unitA.id, tenantIds: [await tenant()], startDate: today, endDate: day(365), rent: "1500" });
    expect(await leaseBlocks(r.leaseId)).toHaveLength(0);
    expect(await db.calendarBlock.count({ where: { unitId: w.unitA.id } })).toBe(0);
  });

  it("becoming both blocks a rolling lease, and gives a fixed one its nights", async () => {
    const make = (slug: string) => db.unit.create({ data: { propertyId: w.propA.id, name: slug, slug, kind: "long_term", status: "available" } });
    const base = { status: "occupied" as const };
    const rolling = await make("rolling-flat");
    await createLease(owner, { unitId: rolling.id, tenantIds: [await tenant()], startDate: today, endDate: day(90), continuesMonthToMonth: true, rent: "1200" });
    await expect(updateUnit(owner, w.propA.id, rolling.id, { name: "rolling-flat", kind: "both", ...base })).rejects.toThrow(/continues month-to-month/);
    const fixed = await make("fixed-flat");
    const r = await createLease(owner, { unitId: fixed.id, tenantIds: [await tenant()], startDate: today, endDate: day(90), continuesMonthToMonth: false, rent: "1200" });
    await updateUnit(owner, w.propA.id, fixed.id, { name: "fixed-flat", kind: "both", ...base });
    expect((await leaseBlocks(r.leaseId)).map((b) => b.status)).toEqual(["active"]);
  });
});

describe("kind changes", () => {
  const none = { leases: 0, rates: 0, listings: 0, reservations: 0 };
  it("both → long-term is blocked by a live listing; both → short-term by a lease; anything → both is allowed", async () => {
    expect(kindChangeBlock({ ...none, listings: 1 }, "long_term")).toMatch(/short-term records/);
    expect(kindChangeBlock({ ...none, leases: 1 }, "short_term")).toMatch(/long-term records/);
    expect(kindChangeBlock({ leases: 3, rates: 1, listings: 1, reservations: 4 }, "both")).toBeNull();
    // The beach unit has its listing and past leases.
    await expect(updateUnit(owner, w.propA.id, beach.unitId, { name: "beach-house", kind: "long_term", status: "occupied" })).rejects.toThrow(/short-term records/);
    await expect(updateUnit(owner, w.propA.id, beach.unitId, { name: "beach-house", kind: "short_term", status: "occupied" })).rejects.toThrow(/long-term records/);
  });

  it("an asking rent can be set on a both unit, not on a short-term one", async () => {
    await setUnitRate(owner, w.propA.id, beach.unitId, { amount: "2200", interval: "month", effectiveFrom: today });
    const st = await unitWithListing("sea-studio", "short_term");
    await expect(setUnitRate(owner, w.propA.id, st.unitId, { amount: "2200", interval: "month", effectiveFrom: today })).rejects.toThrow(/priced on their listing/);
  });
});

describe("calendar occupancy (D-082)", () => {
  it("is guest and lease nights ÷ nights available over the whole year", async () => {
    const p = await db.property.create({ data: { companyId: w.company.id, name: "Shore Row", slug: "shore-row", address1: "9 Shore Rd", city: "Cape May", state: "NJ", zip: "08204" } });
    const u = await db.unit.create({ data: { propertyId: p.id, name: "Shore 1", slug: "shore-1", kind: "both", capacity: 4 } });
    const l = await db.listing.create({
      data: { companyId: w.company.id, propertyId: p.id, unitId: u.id, title: "Shore 1", slug: "shore-1", status: "published", bookingMode: "instant", minStay: 1, advanceNoticeHours: 0, baseNightlyCents: 15_000 },
    });
    // 2031: a 90-night lease and a 5-night stay; 10 owner nights and 5 maintenance nights closed → 95 of 350.
    await createLease(owner, { unitId: u.id, tenantIds: [await tenant()], startDate: "2031-03-01", endDate: "2031-05-30", continuesMonthToMonth: false, rent: "500", billingInterval: "week" });
    await stay(l.id, "2031-06-01", "2031-06-06", "shore@example.com");
    await createBlock(owner, { unitId: u.id, startDate: "2031-07-01", endDate: "2031-07-11", reason: "owner_block" });
    await createBlock(owner, { unitId: u.id, startDate: "2031-06-20", endDate: "2031-06-25", reason: "maintenance" });
    // Preparation nights stay available.
    await createBlock(owner, { unitId: u.id, startDate: "2031-06-06", endDate: "2031-06-07", reason: "preparation" });
    const m = await calendarMonth(owner, "2031-06", p.id);
    expect(m.stats).toMatchObject({ year: "2031", yearBooked: 95, yearLeased: 90, yearClosed: 15, yearAvailable: 350, occupancy: 27 });
    expect(m.rows[0]).toMatchObject({ booked: 5, available: 25 });
    expect((await calendarMonth(owner, "2031-04", p.id)).rows[0]).toMatchObject({ booked: 30, available: 30 });
  });
});
