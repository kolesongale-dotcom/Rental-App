/**
 * Short-term reports (D-069): nights for sale and sold, revenue spread over the nights a
 * stay covers, closed nights, units counted from when their listing went live, cancelled
 * stays left out, payments by day received, and property isolation.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addDays, todayIn, toDb } from "@/lib/dates";
import type { StaffContext } from "@/lib/permissions/context";
import { requestQuote, reserve } from "@/server/stay/site";
import { changeReservation, recordStayPayment } from "@/server/st/reservations";
import { stReport, stReportCsv } from "@/server/st/reports";
import { stToday } from "@/server/st/dashboard";
import { buildWorld, signIn } from "../support/fixtures";

let w: Awaited<ReturnType<typeof buildWorld>>;
let owner: StaffContext;
let managerA: StaffContext;
let unitA2 = "";
const today = todayIn("America/New_York");
const day = (n: number) => addDays(today, n);
let ipN = 0;
const ip = () => `10.3.0.${++ipN % 250}`;
const custom = (from: number, to: number) => ({ period: "custom", from: day(from), to: day(to) });

async function book(slug: string, from: number, nights: number) {
  const { token } = await requestQuote(slug, { checkIn: day(from), checkOut: day(from + nights), adults: 2 }, ip());
  return reserve(token, { firstName: "Rae", lastName: "Port", email: `rae${from}@example.com`, acceptTerms: true }, ip());
}

beforeAll(async () => {
  w = await buildWorld();
  ({ ctx: owner } = await signIn(w.owner.id));
  ({ ctx: managerA } = await signIn(w.managerA.id));
  unitA2 = (await db.unit.create({ data: { propertyId: w.propA.id, name: "A2", slug: "a2", kind: "short_term", capacity: 4 } })).id;
  await db.unit.update({ where: { id: w.unitB.id }, data: { capacity: 6 } });
  const base = { companyId: w.company.id, status: "published" as const, minStay: 1, advanceNoticeHours: 0, checkInTime: "16:00", checkOutTime: "10:00", bookingMode: "instant" as const, publishedAt: new Date(`${day(-30)}T12:00:00Z`) };
  await db.listing.create({ data: { ...base, propertyId: w.propA.id, unitId: unitA2, title: "Report Suite", slug: "report-suite", baseNightlyCents: 10_000 } });
  // Property B's listing went live later: its unit only counts from day 45.
  await db.listing.create({ data: { ...base, propertyId: w.propB.id, unitId: w.unitB.id, title: "Report Cottage", slug: "report-cottage", baseNightlyCents: 20_000, publishedAt: new Date(`${day(45)}T12:00:00Z`) } });
});

describe("nights and revenue", () => {
  it("counts only the nights inside the period and spreads the lodging over them", async () => {
    const r = await book("report-suite", 40, 3);
    const stay = await db.reservation.findUniqueOrThrow({ where: { id: r.id } });
    const all = await stReport(owner, custom(40, 42));
    expect(all.totals.sold).toBe(3);
    expect(all.totals.revenueCents).toBe(stay.lodgingCents);
    const part = await stReport(owner, custom(40, 41));
    expect(part.totals.sold).toBe(2);
    expect(part.totals.revenueCents).toBe(Math.round((stay.lodgingCents * 2) / 3));
    // 2 nights for sale on A2; unit B is not live yet.
    expect(part.totals.forSale).toBe(2);
  });

  it("units count from when their listing went live; closed nights are not for sale", async () => {
    const before = await stReport(owner, custom(44, 46));
    expect(before.units.find((u) => u.id === w.unitB.id)!.forSale).toBe(2); // days 45 and 46
    await db.calendarBlock.create({ data: { companyId: w.company.id, propertyId: w.propA.id, unitId: unitA2, startDate: toDb(day(44)), endDate: toDb(day(46)), reason: "owner_block" } });
    const after = await stReport(owner, custom(44, 46));
    expect(after.units.find((u) => u.id === unitA2)!.forSale).toBe(1);
  });

  it("leaves cancelled stays out and counts payments by the day received", async () => {
    const r = await book("report-suite", 60, 2);
    await recordStayPayment(owner, r.id, { amount: "50.00", method: "cash", receivedOn: today });
    expect((await stReport(owner, custom(60, 61))).totals.sold).toBe(2);
    await changeReservation(owner, r.id, { op: "cancel", reason: "Test" });
    expect((await stReport(owner, custom(60, 61))).totals.sold).toBe(0);
    const cash = await stReport(owner, custom(0, 0));
    expect(cash.totals.cashCents).toBe(5_000);
  });

  it("the CSV has a row per month and a total", async () => {
    const csv = stReportCsv(await stReport(owner, custom(40, 42)));
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toBe("Month,Nights for sale,Nights sold,Occupancy %,Room revenue,Average nightly rate,Revenue per available night,Cash received");
    expect(lines.at(-1)).toMatch(/^Total,/);
  });
});

describe("isolation", () => {
  it("a manager of A sees only A's units and properties", async () => {
    const r = await stReport(managerA, custom(40, 50));
    expect(r.units.map((u) => u.id)).toEqual([unitA2]);
    expect(r.properties.map((p) => p.id)).toEqual([w.propA.id]);
    const forged = await stReport(managerA, { ...custom(40, 50), property: w.propB.id });
    expect(forged.propertyId).toBeNull();
    expect(forged.units.map((u) => u.id)).toEqual([unitA2]);
  });

  it("Today lists only stays the user can see", async () => {
    await book("report-cottage", 3, 2);
    const mine = await stToday(managerA, null);
    expect(mine.upcoming.some((s) => s.listing === "Report Cottage")).toBe(false);
    const all = await stToday(owner, null);
    expect(all.upcoming.some((s) => s.listing === "Report Cottage")).toBe(true);
  });
});
