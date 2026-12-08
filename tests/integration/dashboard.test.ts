/**
 * Dashboard and reports: numbers follow the property scope, voided money is
 * left out, periods resolve correctly, and the CSV opens cleanly in Excel.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { todayIn, startOfMonth } from "@/lib/dates";
import type { StaffContext } from "@/lib/permissions/context";
import { createTenant } from "@/server/lt/tenants";
import { createLease } from "@/server/lt/leases";
import { paymentDeps, recordPayment } from "@/server/lt/payments";
import { expenseCategories, recordExpense, voidExpense } from "@/server/lt/expenses";
import { financialReport, ltOverview, periodRange, reportCsv } from "@/server/lt/dashboard";
import { createUnit } from "@/server/portfolio";
import { GET as csvRoute } from "@/app/api/reports/income-expenses/route";
import { buildWorld, signIn } from "../support/fixtures";

let w: Awaited<ReturnType<typeof buildWorld>>;
let owner: StaffContext;
let managerA: StaffContext;
let ownerToken: string;
const today = todayIn("America/New_York");

beforeAll(async () => {
  w = await buildWorld();
  ({ ctx: owner, token: ownerToken } = await signIn(w.owner.id));
  ({ ctx: managerA } = await signIn(w.managerA.id));
  const repairs = (await expenseCategories(owner)).find((c) => c.name === "Repairs")!.id;
  const taxes = (await expenseCategories(owner)).find((c) => c.name === "Taxes")!.id;
  // Property A: $1,000 rent paid, $200 repairs, $50 voided.
  const tA = (await createTenant(owner, { firstName: "Ada", lastName: "Paid", phone: "215-555-0130" })).id;
  const leaseA = (await createLease(owner, { unitId: w.unitA.id, tenantIds: [tA], startDate: startOfMonth(today), endDate: "2099-12-31", rent: "1000" })).leaseId;
  const depsA = await paymentDeps(owner, leaseA);
  await recordPayment(owner, leaseA, { amount: "1000", receivedOn: today, method: "check", invoiceId: depsA.openInvoices[0]?.id });
  await recordExpense(owner, { propertyId: w.propA.id, categoryId: repairs, incurredOn: today, amount: "200" });
  const voided = await recordExpense(owner, { propertyId: w.propA.id, categoryId: repairs, incurredOn: today, amount: "50" });
  await voidExpense(owner, voided.id, { reason: "duplicate" });
  // Property B: $700 taxes, nothing collected.
  const unitB2 = await createUnit(owner, w.propB.id, { name: "B2", status: "available" });
  const tB = (await createTenant(owner, { firstName: "Bo", lastName: "Owing", phone: "609-555-0131" })).id;
  await createLease(owner, { unitId: unitB2.id, tenantIds: [tB], startDate: startOfMonth(today), endDate: "2099-12-31", rent: "900" });
  await recordExpense(owner, { propertyId: w.propB.id, categoryId: taxes, incurredOn: today, amount: "700" });
});

describe("dashboard", () => {
  it("owner sees both properties; voided expenses don't count", async () => {
    const o = await ltOverview(owner, null);
    expect(o.payments?.collectedCents).toBe(100_000);
    expect(o.expenses?.thisMonthCents).toBe(90_000);
    expect(o.units?.occupied).toBeGreaterThanOrEqual(2);
    expect(o.activity.length).toBeGreaterThan(0);
  });

  it("manager A sees only Property A, and the property filter narrows it", async () => {
    const o = await ltOverview(managerA, null);
    expect(o.payments?.collectedCents).toBe(100_000);
    expect(o.expenses?.thisMonthCents).toBe(20_000);
    expect(o.activity.every((a) => a.property === null || a.property === w.propA.name)).toBe(true);
    const onlyB = await ltOverview(owner, w.propB.id);
    expect(onlyB.payments?.collectedCents).toBe(0);
    expect(onlyB.expenses?.thisMonthCents).toBe(70_000);
  });
});

describe("financial report", () => {
  it("totals by property, Schedule E line and month", async () => {
    const r = await financialReport(owner, { period: "month" });
    expect(r.totals).toMatchObject({ incomeCents: 100_000, expenseCents: 90_000, netCents: 10_000 });
    expect(r.byProperty.find((p) => p.id === w.propB.id)?.netCents).toBe(-70_000);
    expect(r.byCategory.map((c) => [c.line, c.cents])).toEqual([
      [14, 20_000],
      [16, 70_000],
    ]);
    expect(r.byMonth).toHaveLength(1);
  });

  it("is scoped for manager A, even when asking for Property B", async () => {
    const r = await financialReport(managerA, { period: "year", property: w.propB.id });
    expect(r.propertyId).toBeNull();
    expect(r.byProperty.map((p) => p.id)).toEqual([w.propA.id]);
    expect(r.totals.expenseCents).toBe(20_000);
  });

  it("resolves periods", () => {
    expect(periodRange("quarter", "2027-05-14")).toEqual({ from: "2027-04-01", to: "2027-06-30" });
    expect(periodRange("last_year", "2027-05-14")).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    expect(periodRange("custom", "2027-05-14", "2027-02-01", "2027-02-10")).toEqual({ from: "2027-02-01", to: "2027-02-10" });
    expect(periodRange("custom", "2027-05-14", "2027-03-01", "2027-02-01")).toEqual({ from: "2027-01-01", to: "2027-12-31" });
  });

  it("CSV has a BOM, US dates and plain amounts, behind sign-in", async () => {
    const csv = reportCsv(await financialReport(owner, { period: "month" }));
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toMatch(/\d{2}\/\d{2}\/\d{4} to /);
    expect(csv).toContain("Total,1000.00,900.00,100.00");
    const res = await csvRoute(new NextRequest("http://localhost:3100/api/reports/income-expenses?period=month", { headers: { cookie: `rp_staff=${ownerToken}` } }));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect((await csvRoute(new NextRequest("http://localhost:3100/api/reports/income-expenses"))).status).toBe(401);
  });
});
