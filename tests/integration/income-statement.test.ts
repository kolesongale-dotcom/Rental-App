/**
 * The 12-month income statement (D-070): cash by month received, rent and late fees split
 * by what the paid invoice was for, short-term payments split into lodging, fees and taxes
 * (taxes kept out of income), permissions and property isolation, and the workbook itself.
 */
import ExcelJS from "exceljs";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addDays, startOfMonth, todayIn } from "@/lib/dates";
import type { StaffContext } from "@/lib/permissions/context";
import { createTenant } from "@/server/lt/tenants";
import { createLease } from "@/server/lt/leases";
import { adjustInvoice } from "@/server/lt/invoices";
import { recordPayment } from "@/server/lt/payments";
import { requestQuote, reserve } from "@/server/stay/site";
import { recordStayPayment } from "@/server/st/reservations";
import type { Reservation } from "@/generated/prisma/client";
import { incomeStatementData, incomeStatementXlsx } from "@/server/reports/income-statement";
import { buildWorld, signIn } from "../support/fixtures";

let w: Awaited<ReturnType<typeof buildWorld>>;
let owner: StaffContext;
let managerA: StaffContext;
let staffNone: StaffContext;
let stay: Reservation;
const today = todayIn("America/New_York");
const year = Number(today.slice(0, 4));
const month = Number(today.slice(5, 7)) - 1;

beforeAll(async () => {
  w = await buildWorld();
  ({ ctx: owner } = await signIn(w.owner.id));
  ({ ctx: managerA } = await signIn(w.managerA.id));
  ({ ctx: staffNone } = await signIn(w.staffNone.id));
  const t = await createTenant(owner, { firstName: "Ivy", lastName: "Income", phone: "215-555-0111" });
  const leaseId = (await createLease(owner, { unitId: w.unitA.id, tenantIds: [t.id], startDate: startOfMonth(today), endDate: "2099-12-31", rent: "1000", dueDay: 1 })).leaseId;
  const first = await db.invoice.findFirstOrThrow({ where: { leaseId }, orderBy: { dueDate: "asc" } });
  await adjustInvoice(owner, first.id, { type: "charge", amount: "50", reason: "Late fee" });
  await recordPayment(owner, leaseId, { amount: "1,050", receivedOn: today, method: "check", invoiceId: first.id });

  // A short-term stay on property B with a cleaning fee and a lodging tax, booked the normal way, half paid.
  await db.unit.update({ where: { id: w.unitB.id }, data: { kind: "short_term", capacity: 4 } });
  const listing = await db.listing.create({
    data: { companyId: w.company.id, propertyId: w.propB.id, unitId: w.unitB.id, title: "B Stay", slug: "b-stay", status: "published", bookingMode: "instant", minStay: 1, advanceNoticeHours: 0, baseNightlyCents: 15_000 },
  });
  await db.fee.create({ data: { listingId: listing.id, name: "Cleaning", feeType: "cleaning", calc: "fixed", amountCents: 6_000, taxable: false } });
  await db.taxRule.create({ data: { listingId: listing.id, name: "Lodging tax", rateBps: 1_000 } });
  const { token } = await requestQuote("b-stay", { checkIn: addDays(today, 30), checkOut: addDays(today, 32), adults: 2 }, "10.4.0.1");
  const booked = await reserve(token, { firstName: "Gus", lastName: "Guest", email: "gus@example.com", acceptTerms: true }, "10.4.0.2");
  stay = await db.reservation.findUniqueOrThrow({ where: { id: booked.id } });
  await recordStayPayment(owner, stay.id, { amount: (stay.totalCents / 200).toFixed(2), method: "cash", receivedOn: today });
});

describe("income statement", () => {
  it("splits rent from late fees, and stay payments into lodging, fees and taxes", async () => {
    const d = await incomeStatementData(owner, { year: String(year) });
    expect(d.revenue.rent[month]).toBe(100_000);
    expect(d.revenue.late[month]).toBe(5_000);
    // Half the stay paid: half of each part, taxes kept out of income.
    expect(stay.taxCents).toBeGreaterThan(0);
    expect(stay.feeCents).toBe(6_000);
    const paid = stay.totalCents / 2;
    expect(d.revenue.lodging[month] + d.revenue.fees[month] + d.taxes[month]).toBe(paid);
    expect(d.revenue.lodging[month]).toBe(Math.round((paid * stay.lodgingCents) / stay.totalCents));
    expect(d.revenue.fees[month]).toBe(Math.round((paid * stay.feeCents) / stay.totalCents));
  });

  it("a manager of A sees only A; staff without reports are refused", async () => {
    const d = await incomeStatementData(managerA, { year: String(year), property: w.propB.id });
    expect(d.revenue.rent[month]).toBe(100_000);
    expect(d.revenue.lodging.every((c) => c === 0)).toBe(true);
    await expect(incomeStatementData(staffNone, {})).rejects.toThrow();
  });

  it("builds the workbook in the owner's layout with totals that add up", async () => {
    const d = await incomeStatementData(owner, { year: String(year) });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await incomeStatementXlsx(d)) as unknown as ArrayBuffer);
    const ws = wb.getWorksheet("Income Statement")!;
    expect(ws.getCell("A3").value).toBe("12 Month Income Statement — Actual");
    expect(ws.getCell("A4").value).toBe(`Period = Jan ${year} – Dec ${year}`);
    expect(ws.getCell("B7").value).toBe("Account Name");
    const rowOf = (name: string) => { let r = 0; ws.eachRow((row, n) => { if (row.getCell(2).value === name) r = n; }); return r; };
    const result = (r: number) => (ws.getCell(`O${r}`).value as { result: number }).result;
    const st = (d.revenue.lodging[month] + d.revenue.fees[month]) / 100;
    expect(result(rowOf("Total Revenue"))).toBeCloseTo(1_000 + 50 + st, 2);
    expect(result(rowOf("NET INCOME"))).toBeCloseTo(1_050 + st, 2);
    expect(result(rowOf("Memo: lodging taxes collected (not income)"))).toBeCloseTo(d.taxes[month] / 100, 2);
    expect(ws.getCell(`O${rowOf("Total Revenue")}`).value).toMatchObject({ formula: expect.stringMatching(/^SUBTOTAL\(9,O\d+:O\d+\)$/) });
  });
});
