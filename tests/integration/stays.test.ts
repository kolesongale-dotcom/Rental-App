/**
 * Short-term listings, rates and the calendar: one listing per unit, pricing from the
 * listing or its default plan, seasons and fees in a price check, and no double bookings
 * (the database refuses overlapping holds, even when many arrive at once).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addDays, todayIn } from "@/lib/dates";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { checkPrice, createListing, deleteFee, getListing, listingTable, saveFee, saveTax, setListingStatus, updateListing, type ListingInput } from "@/server/st/listings";
import { createRatePlan, getRatePlan, ratePlanTable, savePolicy, saveSeason, setRatePlanStatus } from "@/server/st/rates";
import { calendarMonth, createBlock, holdNights, NightsTakenError, releaseBlock } from "@/server/st/calendar";
import { buildWorld, signIn } from "../support/fixtures";

let w: Awaited<ReturnType<typeof buildWorld>>;
let owner: StaffContext;
let managerA: StaffContext;
let staff: StaffContext;
let unitA2: string; // short-term unit in Property A (manager A's)
let listingA: string;
let listingB: string;
let policy: string;
const today = todayIn("America/New_York");
const day = (n: number) => addDays(today, n);

const listing = (unitId: string, over: Partial<ListingInput> = {}): ListingInput => ({
  unitId,
  title: "Garden Suite",
  description: "A quiet suite with a garden view, a full kitchen and a fast connection for remote work.",
  bookingMode: "instant",
  baseNightly: "150",
  securityDeposit: "200",
  minStay: 2,
  maxStay: "",
  advanceNoticeHours: 24,
  bookingWindowDays: 365,
  checkInTime: "16:00",
  checkOutTime: "10:00",
  houseRules: "No smoking\nNo parties",
  amenities: "Wi-Fi\nKitchen",
  paymentLinkUrl: "https://pay.example.com/suite",
  paymentDueHours: 48,
  ...over,
});

beforeAll(async () => {
  w = await buildWorld();
  ({ ctx: owner } = await signIn(w.owner.id));
  ({ ctx: managerA } = await signIn(w.managerA.id));
  ({ ctx: staff } = await signIn(w.staffNone.id));
  unitA2 = (await db.unit.create({ data: { propertyId: w.propA.id, name: "A2", slug: "a2", kind: "short_term", capacity: 4 } })).id;
  await db.unit.update({ where: { id: w.unitB.id }, data: { capacity: 6 } });
});

describe("listings", () => {
  it("creates one listing per short-term unit, with a unique slug", async () => {
    policy = await savePolicy(owner, null, { name: "Moderate", type: "moderate", summary: "Full refund up to 5 days before check-in.", freeCancelDays: 5, isActive: true });
    listingA = (await createListing(managerA, listing(unitA2, { cancellationPolicyId: policy }))).id;
    listingB = (await createListing(owner, listing(w.unitB.id))).id;
    const [a, b] = await Promise.all([db.listing.findUniqueOrThrow({ where: { id: listingA } }), db.listing.findUniqueOrThrow({ where: { id: listingB } })]);
    expect(a).toMatchObject({ slug: "garden-suite", status: "draft", baseNightlyCents: 15000, houseRules: ["No smoking", "No parties"] });
    expect(b.slug).toBe("garden-suite-2");
    await expect(createListing(owner, listing(unitA2))).rejects.toThrow(/already has a listing/);
    await expect(createListing(owner, listing(w.unitA.id))).rejects.toThrow(/Only short-term units/);
  });

  it("validates input: http links, max below min, bad times", async () => {
    await expect(updateListing(owner, listingA, listing(unitA2, { paymentLinkUrl: "http://pay.example.com" }))).rejects.toThrow();
    await expect(updateListing(owner, listingA, listing(unitA2, { minStay: 5, maxStay: "3" }))).rejects.toThrow();
    await expect(updateListing(owner, listingA, listing(unitA2, { checkInTime: "4pm" }))).rejects.toThrow();
  });

  it("readiness shows gaps; publishing needs a nightly rate", async () => {
    const b = await getListing(owner, listingB);
    expect(b.readiness.filter((r) => !r.ready).map((r) => r.id)).toEqual(["policy"]);
    await updateListing(owner, listingB, listing(w.unitB.id, { baseNightly: "0" }));
    await expect(setListingStatus(owner, listingB, { op: "publish" })).rejects.toThrow(/nightly rate/);
    await updateListing(owner, listingB, listing(w.unitB.id, { baseNightly: "220", cancellationPolicyId: policy }));
    await setListingStatus(owner, listingB, { op: "publish" });
    expect((await getListing(owner, listingB)).status).toBe("published");
  });

  it("manager A sees and changes only Property A's listing", async () => {
    const t = await listingTable(managerA, {});
    expect(t.page.rows.map((r) => r.id)).toEqual([listingA]);
    await expect(getListing(managerA, listingB)).rejects.toBeInstanceOf(NotFoundError);
    await expect(updateListing(managerA, listingB, listing(w.unitB.id))).rejects.toBeInstanceOf(NotFoundError);
    await expect(setListingStatus(managerA, listingB, { op: "pause" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(createListing(staff, listing(unitA2))).rejects.toThrow(); // staff: no unit in scope, no manage permission
  });
});

describe("rates and price checks", () => {
  it("a rate plan replaces the listing's base rate; seasons and fees price the stay", async () => {
    const plan = await createRatePlan(owner, { listingId: listingA, name: "Standard", baseNightly: "180", minStay: "", maxStay: "", weeklyDiscount: "10", monthlyDiscount: "", isDefault: false });
    expect((await db.ratePlan.findUniqueOrThrow({ where: { id: plan.id } })).isDefault).toBe(true); // first plan is the default
    expect((await getListing(owner, listingA)).nightlyCents).toBe(18000);
    await saveSeason(owner, plan.id, null, { name: "Holiday", startDate: day(30), endDate: day(32), kind: "price", nightly: "300", adjustment: "", minStay: "", priority: 5, isActive: true });
    await saveFee(owner, listingA, null, { name: "Cleaning", feeType: "cleaning", calc: "fixed", amount: "95", percent: "", taxable: false, required: true, isActive: true });
    await saveTax(owner, listingA, null, { name: "PA hotel tax", jurisdiction: "Pennsylvania", registrationNo: "", rate: "6", inclusive: false, isActive: true });
    const q = await checkPrice(owner, listingA, { checkIn: day(29), checkOut: day(33), guests: 2 });
    expect(q.nights.map((n) => n.cents)).toEqual([18000, 30000, 30000, 18000]);
    expect(q.feeCents).toBe(9500);
    expect(q.taxCents).toBe(Math.round(96000 * 0.06));
    expect(q.totalCents).toBe(96000 + 9500 + 5760);
    await expect(checkPrice(owner, listingA, { checkIn: day(29), checkOut: day(30), guests: 2 })).rejects.toThrow(/shortest stay/);
    await expect(checkPrice(owner, listingA, { checkIn: day(29), checkOut: day(31), guests: 9 })).rejects.toThrow(/sleeps up to 4/);
  });

  it("the database refuses a season with both a price and a percentage, and only one default plan", async () => {
    const plan = await db.ratePlan.findFirstOrThrow({ where: { listingId: listingA } });
    await expect(db.seasonalRate.create({ data: { ratePlanId: plan.id, name: "Bad", startDate: new Date("2027-01-01"), endDate: new Date("2027-01-05"), nightlyCents: 100, adjustmentBps: 100 } })).rejects.toThrow();
    await expect(db.ratePlan.create({ data: { listingId: listingA, name: "Second default", baseNightlyCents: 100, isDefault: true } })).rejects.toThrow();
    const p2 = await createRatePlan(owner, { listingId: listingA, name: "Winter", baseNightly: "120", isDefault: true });
    expect((await db.ratePlan.findMany({ where: { listingId: listingA, isDefault: true } })).map((p) => p.id)).toEqual([p2.id]);
    await setRatePlanStatus(owner, plan.id, { op: "make_default" });
    expect((await getListing(owner, listingA)).nightlyCents).toBe(18000);
  });

  it("fees can be removed; plans and seasons stay inside the manager's properties", async () => {
    const fee = await db.fee.findFirstOrThrow({ where: { listingId: listingA } });
    await deleteFee(managerA, listingA, fee.id);
    expect(await db.fee.count({ where: { listingId: listingA } })).toBe(0);
    const bPlan = await createRatePlan(owner, { listingId: listingB, name: "B plan", baseNightly: "250" });
    await expect(getRatePlan(managerA, bPlan.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(saveSeason(managerA, bPlan.id, null, { name: "x", startDate: day(1), endDate: day(2), kind: "price", nightly: "1", isActive: true })).rejects.toBeInstanceOf(NotFoundError);
    await expect(createRatePlan(managerA, { listingId: listingB, name: "Sneaky", baseNightly: "1" })).rejects.toThrow(/Choose a listing/);
    expect((await ratePlanTable(managerA, {})).page.rows.every((r) => r.listing.id === listingA)).toBe(true);
  });
});

describe("calendar: no double bookings", () => {
  it("holds nights, refuses overlaps, allows back-to-back, and releases", async () => {
    const b1 = await createBlock(managerA, { unitId: unitA2, startDate: day(10), endDate: day(13), reason: "owner_block", notes: "Family visit" });
    await expect(createBlock(managerA, { unitId: unitA2, startDate: day(12), endDate: day(14), reason: "maintenance" })).rejects.toBeInstanceOf(NightsTakenError);
    await createBlock(managerA, { unitId: unitA2, startDate: day(13), endDate: day(14), reason: "preparation" }); // check-out day is free
    await expect(createBlock(managerA, { unitId: unitA2, startDate: day(-1), endDate: day(1), reason: "owner_block" })).rejects.toThrow(/past/);
    await expect(createBlock(managerA, { unitId: unitA2, startDate: day(5), endDate: day(5), reason: "owner_block" })).rejects.toThrow();
    await releaseBlock(managerA, b1.id);
    await createBlock(managerA, { unitId: unitA2, startDate: day(11), endDate: day(12), reason: "maintenance" }); // released nights are free again
  });

  it("the database itself refuses overlapping active holds (no app code involved)", async () => {
    const base = { companyId: w.company.id, propertyId: w.propB.id, unitId: w.unitB.id, reason: "owner_block" as const };
    await db.calendarBlock.create({ data: { ...base, startDate: new Date(`${day(40)}T00:00:00Z`), endDate: new Date(`${day(45)}T00:00:00Z`) } });
    await expect(db.calendarBlock.create({ data: { ...base, startDate: new Date(`${day(44)}T00:00:00Z`), endDate: new Date(`${day(46)}T00:00:00Z`) } })).rejects.toThrow(/calendar_block_no_overlap|23P01|exclusion/i);
    // A released hold doesn't count.
    await db.calendarBlock.create({ data: { ...base, status: "released", startDate: new Date(`${day(44)}T00:00:00Z`), endDate: new Date(`${day(46)}T00:00:00Z`) } });
  });

  it("20 people holding the same nights at once: exactly one succeeds", async () => {
    const attempts = await Promise.allSettled(
      Array.from({ length: 20 }, () => createBlock(owner, { unitId: w.unitB.id, startDate: day(60), endDate: day(63), reason: "owner_block" })),
    );
    expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(1);
    const failures = attempts.filter((a): a is PromiseRejectedResult => a.status === "rejected");
    expect(failures.every((f) => f.reason instanceof NightsTakenError)).toBe(true);
    expect(await db.calendarBlock.count({ where: { unitId: w.unitB.id, status: "active", startDate: new Date(`${day(60)}T00:00:00Z`) } })).toBe(1);
  });

  it("concurrent writers that skip the row lock are still stopped by the constraint", async () => {
    const tries = await Promise.allSettled(
      Array.from({ length: 10 }, (_, i) =>
        db.calendarBlock.create({
          data: { companyId: w.company.id, propertyId: w.propB.id, unitId: w.unitB.id, reason: "owner_block", startDate: new Date(`${day(80 + (i % 2))}T00:00:00Z`), endDate: new Date(`${day(83)}T00:00:00Z`) },
        }),
      ),
    );
    expect(tries.filter((t) => t.status === "fulfilled")).toHaveLength(1);
  });

  it("holdNights inside a caller's transaction rolls the whole thing back on a clash", async () => {
    await expect(
      db.$transaction(async (tx) => {
        await tx.auditLog.create({ data: { action: "test.marker", companyId: w.company.id } });
        await holdNights(tx, { companyId: w.company.id, propertyId: w.propB.id, unitId: w.unitB.id, startDate: day(61), endDate: day(62), reason: "owner_block" });
      }),
    ).rejects.toBeInstanceOf(NightsTakenError);
    expect(await db.auditLog.count({ where: { action: "test.marker" } })).toBe(0);
  });

  it("month view and permissions: manager A sees only A's units; staff can't hold nights; B's holds are 404 for A", async () => {
    const m = await calendarMonth(managerA, day(10).slice(0, 7));
    expect(m.rows.map((r) => r.id)).toEqual([unitA2]);
    expect(m.blocks.every((b) => b.unitId === unitA2)).toBe(true);
    const bHold = await db.calendarBlock.findFirstOrThrow({ where: { unitId: w.unitB.id, status: "active" } });
    await expect(releaseBlock(managerA, bHold.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(createBlock(managerA, { unitId: w.unitB.id, startDate: day(90), endDate: day(91), reason: "owner_block" })).rejects.toThrow(/Choose a unit/);
    const { ctx: staffA } = await signIn((await db.user.create({ data: { email: "s2@test.dev", name: "Staff A", status: "active", memberships: { create: { companyId: w.company.id, roleId: w.roles.staff, propertyAccess: { create: { propertyId: w.propA.id } } } } } })).id);
    expect((await calendarMonth(staffA, undefined)).canManage).toBe(false);
    await expect(createBlock(staffA, { unitId: unitA2, startDate: day(90), endDate: day(91), reason: "owner_block" })).rejects.toThrow();
    expect(await calendarMonth(managerA, "2027-13")).toMatchObject({ invalid: "2027-13", month: today.slice(0, 7) });
  });
});
