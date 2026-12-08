/**
 * Late fees (D-073): company and lease rules, the daily job (after the grace period, from 8 a.m.,
 * once per invoice, never for rent already late when fees were turned on), notices to everyone
 * on the lease, waiving, validation and the database guard.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addDays, addMonths, fromDb, startOfMonth, todayIn, type ISODate } from "@/lib/dates";
import type { StaffContext } from "@/lib/permissions/context";
import { createTenant } from "@/server/lt/tenants";
import { createLease } from "@/server/lt/leases";
import { chargeLateFees, getLeaseLateFee, lateFrom, setLeaseLateFee, updateLateFeeSettings, waiveLateFee } from "@/server/lt/late-fees";
import { recordPayment } from "@/server/lt/payments";
import { buildWorld, signIn } from "../support/fixtures";

let w: Awaited<ReturnType<typeof buildWorld>>;
let owner: StaffContext;
let managerA: StaffContext;
const today = todayIn("America/New_York");
const start = startOfMonth(today);
const at = (day: ISODate, utcHour = 17) => new Date(`${day}T${String(utcHour).padStart(2, "0")}:00:00Z`);
let leaseA = "";
let leaseB = "";

const rentInvoices = (leaseId: string) => db.invoice.findMany({ where: { leaseId, kind: "rent" }, orderBy: { dueDate: "asc" }, include: { lines: true } });

beforeAll(async () => {
  w = await buildWorld();
  ({ ctx: owner } = await signIn(w.owner.id));
  ({ ctx: managerA } = await signIn(w.managerA.id));
  const p = await createTenant(owner, { firstName: "Pat", lastName: "Primary", phone: "215-555-0101", email: "pat.primary@example.com" });
  const c = await createTenant(owner, { firstName: "Cal", lastName: "Cotenant", phone: "215-555-0102", email: "cal.cotenant@example.com" });
  leaseA = (await createLease(owner, { unitId: w.unitA.id, tenantIds: [p.id, c.id], startDate: start, endDate: "2099-12-31", rent: "1000", dueDay: 1 })).leaseId;
  const unitB = await db.unit.update({ where: { id: w.unitB.id }, data: { kind: "long_term" } });
  const q = await createTenant(owner, { firstName: "Quin", lastName: "Percent", phone: "215-555-0103", email: "quin@example.com" });
  leaseB = (await createLease(owner, { unitId: unitB.id, tenantIds: [q.id], startDate: start, endDate: "2099-12-31", rent: "1200", dueDay: 1 })).leaseId;
});

describe("settings", () => {
  it("checks amounts and needs company settings", async () => {
    await expect(updateLateFeeSettings(owner, { type: "flat", amount: "0", graceDays: 5 })).rejects.toThrow();
    await expect(updateLateFeeSettings(owner, { type: "percent", amount: "150", graceDays: 5 })).rejects.toThrow();
    await expect(updateLateFeeSettings(owner, { type: "flat", amount: "50", graceDays: 90 })).rejects.toThrow();
    await expect(updateLateFeeSettings(managerA, { type: "flat", amount: "50", graceDays: 5 })).rejects.toThrow();
  });

  it("with fees off, nothing is charged", async () => {
    const r = await chargeLateFees(at(addMonths(start, 2)));
    expect(r.charged).toBe(0);
  });
});

describe("the daily job", () => {
  it("adds the fee once after the grace period, from 8 a.m., and emails everyone on the lease", async () => {
    await updateLateFeeSettings(owner, { type: "flat", amount: "50", graceDays: 5 });
    expect(fromDb((await db.company.findUniqueOrThrow({ where: { id: w.company.id } })).lateFeesSince)).toBe(today);
    await setLeaseLateFee(owner, leaseB, { type: "percent", amount: "7.5", graceDays: 0 });

    const [, next] = await rentInvoices(leaseA);
    const nextDue = fromDb(next.dueDate)!;
    const feeOnNext = async () => (await db.invoice.findUniqueOrThrow({ where: { id: next.id } })).lateFeeOn;
    // The last day of the grace period: not yet (other invoices may be charged meanwhile).
    await chargeLateFees(at(addDays(nextDue, 5)));
    expect(await feeOnNext()).toBeNull();
    // The next day, before 8 a.m. in New York: not yet.
    const day = lateFrom(nextDue, 5);
    expect((await chargeLateFees(at(day, 11))).charged).toBe(0);
    await chargeLateFees(at(day));
    expect(await feeOnNext()).not.toBeNull();

    const after = await rentInvoices(leaseA);
    const fee = after[1].lines.filter((l) => l.kind === "late_fee");
    expect(fee.map((l) => l.amountCents)).toEqual([5000]);
    expect(after[1].totalCents).toBe(105_000);
    expect(fromDb(after[1].lateFeeOn)).toBe(day);
    // This month's rent was already late (or not) when fees were turned on today: charged only if it became late from today.
    const firstLate = lateFrom(fromDb(after[0].dueDate)!, 5) >= today;
    expect(after[0].lines.some((l) => l.kind === "late_fee")).toBe(firstLate);

    const notices = await db.reminderLog.findMany({ where: { invoiceId: next.id, type: "late_fee" } });
    expect(notices.map((n) => n.toEmail).sort()).toEqual(["cal.cotenant@example.com", "pat.primary@example.com"]);
    expect(await db.outboundEmail.count({ where: { template: "late_fee_notice", to: "pat.primary@example.com" } })).toBeGreaterThanOrEqual(1);

    // Running again changes nothing.
    const again = await chargeLateFees(at(day, 20));
    const still = await rentInvoices(leaseA);
    expect(still[1].lines.filter((l) => l.kind === "late_fee")).toHaveLength(1);
    expect(again.notices).toBe(0);
  });

  it("a lease's own rule: a percentage of the rent, no grace", async () => {
    const [, next] = await rentInvoices(leaseB);
    const due = fromDb(next.dueDate)!;
    await chargeLateFees(at(addDays(due, 1)));
    const after = (await rentInvoices(leaseB))[1];
    expect(after.lines.filter((l) => l.kind === "late_fee").map((l) => l.amountCents)).toEqual([9000]); // 7.5% of $1,200
    const v = await getLeaseLateFee(owner, leaseB);
    expect(v.usesDefault).toBe(false);
    expect(v.summary).toBe("7.5% of rent if unpaid 0 days after the due date");
  });

  it("a paid invoice or a lease set to no fee isn't charged", async () => {
    await setLeaseLateFee(owner, leaseB, { type: "none", amount: "", graceDays: 5 });
    const third = (await rentInvoices(leaseA))[2];
    await recordPayment(owner, leaseA, { amount: String(third.totalCents / 100), receivedOn: today, method: "check", checkNumber: "2001", invoiceId: third.id });
    const thirdB = (await rentInvoices(leaseB))[2];
    await chargeLateFees(at(addDays(fromDb(thirdB.dueDate)!, 10)));
    expect((await rentInvoices(leaseA))[2].lines.some((l) => l.kind === "late_fee")).toBe(false);
    expect((await rentInvoices(leaseB))[2].lines.some((l) => l.kind === "late_fee")).toBe(false);
  });
});

describe("waiving and guards", () => {
  it("waiving adds a credit for the fee, once", async () => {
    const inv = (await rentInvoices(leaseA))[1];
    await waiveLateFee(owner, inv.id);
    const after = await db.invoice.findUniqueOrThrow({ where: { id: inv.id }, include: { adjustments: true } });
    expect(after.totalCents).toBe(100_000);
    expect(after.adjustments.map((a) => [a.amountCents, a.reason])).toEqual([[-5000, "Late fee waived"]]);
    await expect(waiveLateFee(owner, inv.id)).rejects.toThrow(/already waived/);
  });

  it("the late-fee mark can't be changed or cleared", async () => {
    const inv = (await rentInvoices(leaseA))[1];
    await expect(db.invoice.update({ where: { id: inv.id }, data: { lateFeeOn: null } })).rejects.toThrow(/late fee mark/);
  });

  it("the database refuses odd values", async () => {
    await expect(db.company.update({ where: { id: w.company.id }, data: { lateFeeType: "percent", lateFeeAmount: 20_000 } })).rejects.toThrow();
    await expect(db.lease.update({ where: { id: leaseA }, data: { lateFeeType: "flat", lateFeeAmount: null } })).rejects.toThrow();
  });
});
