/** D-075: rent reminders go to everyone on the lease with an email, once each. */
import { beforeAll, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addMonths, fromDb, startOfMonth, todayIn } from "@/lib/dates";
import type { StaffContext } from "@/lib/permissions/context";
import { createTenant } from "@/server/lt/tenants";
import { createLease } from "@/server/lt/leases";
import { sendDueReminders, sendInvoiceReminder, updateReminderSettings } from "@/server/lt/reminders";
import { buildWorld, signIn } from "../support/fixtures";

let owner: StaffContext;
let leaseId = "";
const today = todayIn("America/New_York");

beforeAll(async () => {
  const w = await buildWorld();
  ({ ctx: owner } = await signIn(w.owner.id));
  const p = await createTenant(owner, { firstName: "Pia", lastName: "Primary", phone: "215-555-0111", email: "pia@example.com" });
  const c = await createTenant(owner, { firstName: "Cy", lastName: "Cotenant", phone: "215-555-0112", email: "cy@example.com" });
  const n = await createTenant(owner, { firstName: "No", lastName: "Email", phone: "215-555-0113" });
  leaseId = (await createLease(owner, { unitId: w.unitA.id, tenantIds: [p.id, c.id, n.id], startDate: startOfMonth(today), endDate: "2099-12-31", rent: "900", dueDay: 1 })).leaseId;
  await updateReminderSettings(owner, { enabled: true, daysBefore: 3, overdueDays: "1, 3" });
});

it("the daily reminder reaches the primary tenant and co-tenants, once each", async () => {
  const next = await db.invoice.findFirstOrThrow({ where: { leaseId, kind: "rent", dueDate: { gt: new Date(`${today}T00:00:00Z`) } }, orderBy: { dueDate: "asc" } });
  const due = fromDb(next.dueDate)!;
  const at = new Date(`${due}T17:00:00Z`);
  await sendDueReminders(at);
  await sendDueReminders(at);
  const rows = await db.reminderLog.findMany({ where: { invoiceId: next.id, type: "due_today" } });
  expect(rows.map((r) => r.toEmail).sort()).toEqual(["cy@example.com", "pia@example.com"]);
  expect(addMonths(startOfMonth(today), 1) <= due).toBe(true);
});

it("Send Reminder emails everyone with an address", async () => {
  const inv = await db.invoice.findFirstOrThrow({ where: { leaseId, kind: "rent" }, orderBy: { dueDate: "asc" } });
  const r = await sendInvoiceReminder(owner, inv.id);
  expect(r.to.split(", ").sort()).toEqual(["cy@example.com", "pia@example.com"]);
  await expect(sendInvoiceReminder(owner, inv.id)).rejects.toThrow(/already sent today/);
});
