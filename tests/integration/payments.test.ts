/**
 * Phase 2 slice 2: payments and reminders. Money rules (allocation, partial /
 * paid, no overpayment, void reopens invoices, pending reports don't count),
 * database guards on payment rows, property isolation and reminder dedup.
 */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { memoryOutbox } from "@/lib/mail";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { addDays, addMonths, startOfMonth, todayIn, toDb } from "@/lib/dates";
import { createTenant } from "@/server/lt/tenants";
import { createLease } from "@/server/lt/leases";
import { adjustInvoice, createManualInvoice, getInvoice, voidInvoice } from "@/server/lt/invoices";
import { getPayment, paymentTable, recordPayment, verifyPayment, voidPayment } from "@/server/lt/payments";
import { invoiceReminders, sendDueReminders, sendInvoiceReminder, updateReminderSettings } from "@/server/lt/reminders";
import { runJob } from "@/server/jobs";
import { createUnit } from "@/server/portfolio";
import { buildWorld, signIn } from "../support/fixtures";

let w: Awaited<ReturnType<typeof buildWorld>>;
let owner: StaffContext;
let managerA: StaffContext;
const today = todayIn("America/New_York");
let leaseA: string; // Property A, $1,000/month from last month, due the 1st
let leaseB: string; // Property B
const inv = async (leaseId: string) =>
  db.invoice.findMany({ where: { leaseId, status: { not: "void" } }, orderBy: { dueDate: "asc" } });
const reconcile = async (invoiceId: string) => {
  const i = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
  const s = await db.paymentAllocation.aggregate({ where: { invoiceId, payment: { status: "confirmed" } }, _sum: { amountCents: true } });
  expect(i.paidCents).toBe(s._sum.amountCents ?? 0);
  return i;
};

beforeAll(async () => {
  w = await buildWorld();
  ({ ctx: owner } = await signIn(w.owner.id));
  ({ ctx: managerA } = await signIn(w.managerA.id));
  const start = addMonths(startOfMonth(today), -1);
  const a = await createTenant(owner, { firstName: "Paula", lastName: "Payer", phone: "215-555-0101", email: "paula@test.dev" });
  const a2 = await createTenant(owner, { firstName: "Quinn", lastName: "Payer", phone: "215-555-0102" });
  leaseA = (await createLease(owner, { unitId: w.unitA.id, tenantIds: [a.id, a2.id], startDate: start, endDate: "2099-12-31", rent: "1000", dueDay: 1 })).leaseId;
  const b = await createTenant(owner, { firstName: "Bea", lastName: "Other", phone: "609-555-0103", email: "bea@test.dev" });
  const unitB2 = await createUnit(owner, w.propB.id, { name: "B2", status: "available" });
  leaseB = (await createLease(owner, { unitId: unitB2.id, tenantIds: [b.id], startDate: start, endDate: "2099-12-31", rent: "800", dueDay: 1 })).leaseId;
});

describe("recording payments", () => {
  it("a payment for exactly one invoice marks it paid and gets a receipt number", async () => {
    const [first] = await inv(leaseA);
    const r = await recordPayment(owner, leaseA, { amount: "1,000", receivedOn: today, method: "check", checkNumber: "1042", invoiceId: first.id });
    expect(r.number).toMatch(/^RCT-\d{4}-0001$/);
    const i = await reconcile(first.id);
    expect(i).toMatchObject({ status: "paid", paidCents: 100000 });
    const p = await getPayment(owner, r.id);
    expect(p).toMatchObject({ status: "confirmed", method: "check", checkNumber: "1042", amountCents: 100000 });
    expect(p.tenant?.name).toBe("Paula Payer"); // primary tenant by default
    expect(p.lines).toEqual([expect.objectContaining({ invoiceId: first.id, amountCents: 100000, invoiceBalanceCents: 0 })]);
  });

  it("a partial payment leaves the invoice partial; a lease payment fills oldest first", async () => {
    const [, second, third] = await inv(leaseA);
    await recordPayment(owner, leaseA, { amount: "400", receivedOn: today, method: "zelle", invoiceId: second.id });
    expect(await reconcile(second.id)).toMatchObject({ status: "partial", paidCents: 40000 });
    const quinn = (await db.tenant.findFirstOrThrow({ where: { firstName: "Quinn" } })).id;
    const r = await recordPayment(owner, leaseA, { amount: "900", receivedOn: addDays(today, -1), method: "cash", tenantId: quinn });
    const p = await getPayment(owner, r.id);
    expect(p.tenant?.name).toBe("Quinn Payer");
    expect(p.lines.map((l) => [l.invoiceId, l.amountCents])).toEqual([
      [second.id, 60000],
      [third.id, 30000],
    ]);
    expect(await reconcile(second.id)).toMatchObject({ status: "paid" });
    expect(await reconcile(third.id)).toMatchObject({ status: "partial", paidCents: 30000 });
  });

  it("refuses overpayment, future dates, payers not on the lease, and paid invoices", async () => {
    const open = (await inv(leaseA)).filter((i) => i.status !== "paid");
    const owed = open.reduce((s, i) => s + i.totalCents - i.paidCents, 0);
    await expect(recordPayment(owner, leaseA, { amount: String(owed / 100 + 0.01), receivedOn: today, method: "cash" })).rejects.toThrow(/more than this lease owes/);
    await expect(recordPayment(owner, leaseA, { amount: "10", receivedOn: addDays(today, 1), method: "cash" })).rejects.toThrow(/future/);
    const bea = (await db.tenant.findFirstOrThrow({ where: { firstName: "Bea" } })).id;
    await expect(recordPayment(owner, leaseA, { amount: "10", receivedOn: today, method: "cash", tenantId: bea })).rejects.toThrow(/tenant on this lease/);
    const [paid] = await inv(leaseA);
    await expect(recordPayment(owner, leaseA, { amount: "10", receivedOn: today, method: "cash", invoiceId: paid.id })).rejects.toThrow(/already paid or void/);
    await expect(recordPayment(owner, leaseA, { amount: "0", receivedOn: today, method: "cash" })).rejects.toThrow();
  });

  it("two payments racing for the same balance never overpay", async () => {
    const [, , third] = await inv(leaseA);
    const rest = third.totalCents - third.paidCents;
    // Only the third invoice's balance plus the later ones is owed; pay everything twice at once.
    const owed = (await inv(leaseA)).reduce((s, i) => s + i.totalCents - i.paidCents, 0);
    expect(rest).toBeGreaterThan(0);
    const results = await Promise.allSettled([
      recordPayment(owner, leaseA, { amount: String(owed / 100), receivedOn: today, method: "ach" }),
      recordPayment(owner, leaseA, { amount: String(owed / 100), receivedOn: today, method: "ach" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const i of await inv(leaseA)) expect((await reconcile(i.id)).status).toBe("paid");
  });

  it("an invoice with payments can't be voided or credited below what's paid", async () => {
    const [first] = await inv(leaseA);
    await expect(voidInvoice(owner, first.id, { reason: "x" })).rejects.toThrow(/has payments/);
    await expect(adjustInvoice(owner, first.id, { type: "credit", amount: "1", reason: "x" })).rejects.toThrow(/less than what has already been paid/);
  });
});

describe("void and review", () => {
  it("voiding a payment reopens its invoices; void is final", async () => {
    const { data } = await paymentTable(owner, { search: "RCT" }, { leaseId: leaseA });
    const cash = data.find((p) => p.method === "cash")!;
    await voidPayment(owner, cash.id, { reason: "Entered twice" });
    const p = await getPayment(owner, cash.id);
    expect(p).toMatchObject({ status: "void", voidReason: "Entered twice" });
    for (const l of p.lines) {
      const i = await reconcile(l.invoiceId);
      expect(["partial", "pending"]).toContain(i.status);
    }
    await expect(voidPayment(owner, cash.id, { reason: "again" })).rejects.toThrow(/Only a confirmed payment/);
  });

  it("tenant-reported payments wait as pending and only count once confirmed", async () => {
    const before = await inv(leaseA);
    const target = before.find((i) => i.status !== "paid")!;
    const r = await recordPayment(owner, leaseA, { amount: "100", receivedOn: today, method: "zelle", invoiceId: target.id }, undefined, { source: "tenant" });
    expect((await reconcile(target.id)).paidCents).toBe(target.paidCents);
    expect((await paymentTable(owner, {}, { leaseId: leaseA })).stats.pendingCount).toBe(1);
    await expect(verifyPayment(owner, r.id, { decision: "reject" })).rejects.toThrow();
    await verifyPayment(owner, r.id, { decision: "confirm" });
    expect((await reconcile(target.id)).paidCents).toBe(target.paidCents + 10000);
    await expect(verifyPayment(owner, r.id, { decision: "confirm" })).rejects.toThrow(/already been reviewed/);
  });

  it("confirming a report that would overpay is refused; rejecting keeps it out of the totals", async () => {
    const target = (await inv(leaseA)).find((i) => i.status !== "paid")!;
    const bal = (target.totalCents - target.paidCents) / 100;
    const report = await recordPayment(owner, leaseA, { amount: String(bal), receivedOn: today, method: "venmo", invoiceId: target.id }, undefined, { source: "tenant" });
    await recordPayment(owner, leaseA, { amount: String(bal), receivedOn: today, method: "check", invoiceId: target.id }); // paid another way
    await expect(verifyPayment(owner, report.id, { decision: "confirm" })).rejects.toThrow(/overpay/);
    await verifyPayment(owner, report.id, { decision: "reject", reason: "Paid by check instead" });
    expect((await getPayment(owner, report.id)).status).toBe("rejected");
    await reconcile(target.id);
  });
});

describe("payment database guards", () => {
  let paymentId: string;
  beforeAll(async () => {
    const p = await db.payment.findFirstOrThrow({ where: { leaseId: leaseA, status: "confirmed" }, include: { allocations: true } });
    paymentId = p.id;
  });

  it("amounts and allocations can't be edited or deleted", async () => {
    await expect(db.payment.update({ where: { id: paymentId }, data: { amountCents: 1 } })).rejects.toThrow(/cannot change/);
    await expect(db.payment.delete({ where: { id: paymentId } })).rejects.toThrow(/append-only/);
    await expect(db.paymentAllocation.deleteMany({ where: { paymentId } })).rejects.toThrow(/append-only/);
    await expect(db.paymentAllocation.updateMany({ where: { paymentId }, data: { amountCents: 1 } })).rejects.toThrow(/append-only/);
  });

  it("status only moves forward", async () => {
    await expect(db.payment.update({ where: { id: paymentId }, data: { status: "pending" } })).rejects.toThrow(/cannot go from confirmed to pending/);
  });

  it("an invoice's paid amount can't drift from its confirmed payments", async () => {
    const [first] = await inv(leaseA);
    await expect(db.invoice.update({ where: { id: first.id }, data: { paidCents: { increment: 1 } } })).rejects.toThrow(/does not equal confirmed payments/);
  });

  it("a payment can't be allocated to another lease's invoice, or left unallocated", async () => {
    const [other] = await inv(leaseB);
    const base = {
      companyId: w.company.id,
      propertyId: w.propA.id,
      leaseId: leaseA,
      receivedOn: toDb(today),
      amountCents: 500,
      method: "cash" as const,
      status: "pending" as const,
    };
    await expect(db.payment.create({ data: { ...base, number: "T-1", allocations: { create: [{ invoiceId: other.id, amountCents: 500 }] } } })).rejects.toThrow(/its own lease/);
    await expect(db.payment.create({ data: { ...base, number: "T-2" } })).rejects.toThrow(/does not equal its allocations/);
  });
});

describe("payment isolation", () => {
  it("manager A sees only Property A payments and can't touch Property B", async () => {
    const pb = await recordPayment(owner, leaseB, { amount: "800", receivedOn: today, method: "check" });
    const list = await paymentTable(managerA, {});
    expect(list.data.length).toBeGreaterThan(0);
    expect(list.data.every((p) => p.property.id === w.propA.id)).toBe(true);
    await expect(getPayment(managerA, pb.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(recordPayment(managerA, leaseB, { amount: "1", receivedOn: today, method: "cash" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(voidPayment(managerA, pb.id, { reason: "x" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(verifyPayment(managerA, pb.id, { decision: "confirm" })).rejects.toBeInstanceOf(NotFoundError);
    const [bInv] = await inv(leaseB);
    await expect(sendInvoiceReminder(managerA, bInv.id)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("rent reminders", () => {
  let dueToday: string;
  beforeEach(() => {
    memoryOutbox.length = 0;
  });
  beforeAll(async () => {
    dueToday = (await createManualInvoice(owner, { leaseId: leaseB, dueDate: today, lines: [{ kind: "fee", description: "Water bill", amount: "45" }] })).id;
  });

  it("nothing is sent while reminders are off", async () => {
    const r = await sendDueReminders(new Date(`${today}T17:00:00Z`));
    expect(r.sent).toBe(0);
    expect(memoryOutbox).toHaveLength(0);
  });

  it("sends each due reminder once, from 8 a.m. company time", async () => {
    await updateReminderSettings(owner, { enabled: true, daysBefore: "3", overdueDays: "7, 1, 3, 3" });
    const c = await db.company.findUniqueOrThrow({ where: { id: w.company.id } });
    expect(c.reminderOverdueDays).toEqual([1, 3, 7]);
    expect((await sendDueReminders(new Date(`${today}T09:00:00Z`))).sent).toBe(0); // 4-5 a.m. in New York
    const first = await sendDueReminders(new Date(`${today}T17:00:00Z`));
    expect(first.sent).toBeGreaterThanOrEqual(1);
    const mail = memoryOutbox.find((m) => m.to === "bea@test.dev" && m.template === "rent_reminder_due_today");
    expect(mail?.subject).toBe("Rent is due today: $45.00");
    expect(mail?.text).toContain("Amount due: $45.00");
    const again = await runJob("reminders");
    expect(again.skipped || (again.result as { sent: number }).sent === 0).toBe(true);
    expect((await sendDueReminders(new Date(`${today}T18:00:00Z`))).sent).toBe(0);
    expect(await db.reminderLog.count({ where: { invoiceId: dueToday, type: "due_today" } })).toBe(1);
  });

  it("Send Reminder works once a day per invoice and needs an email", async () => {
    const r = await sendInvoiceReminder(owner, dueToday);
    expect(r.to).toBe("bea@test.dev");
    await expect(sendInvoiceReminder(owner, dueToday)).rejects.toThrow(/already sent today/);
    const history = await invoiceReminders(owner, dueToday);
    expect(history.map((h) => h.type).sort()).toEqual(["due_today", "manual"]);
    // Lease A's primary tenant has an email, so remove it to check the message.
    await db.tenant.updateMany({ where: { firstName: "Paula" }, data: { email: null } });
    const open = (await inv(leaseA)).find((i) => i.status !== "paid");
    if (open) await expect(sendInvoiceReminder(owner, open.id)).rejects.toThrow(/(no|an) email address/);
    const paid = (await inv(leaseA)).find((i) => i.status === "paid")!;
    await expect(sendInvoiceReminder(owner, paid.id)).rejects.toThrow(/nothing left to pay/);
  });

  it("only users with company settings can change reminder settings", async () => {
    await expect(updateReminderSettings(managerA, { enabled: false, daysBefore: "3", overdueDays: "1" })).rejects.toThrow();
    await expect(updateReminderSettings(owner, { enabled: true, daysBefore: "3", overdueDays: "1, 200" })).rejects.toThrow();
  });
});

describe("invoice detail keeps reconciling", () => {
  it("every invoice's paid amount equals its confirmed allocations", async () => {
    for (const i of await db.invoice.findMany()) await reconcile(i.id);
    const detail = await getInvoice(owner, (await inv(leaseA))[0].id);
    expect(detail.paidCents).toBe(detail.totalCents);
  });
});
