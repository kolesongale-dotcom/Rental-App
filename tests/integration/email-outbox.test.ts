/**
 * Admin → Email (D-077): reminders held for review wait in the Outbox, are sent (as they are or
 * edited) or discarded once, and mark the reminder delivered; the test send; permissions.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { memoryOutbox } from "@/lib/mail";
import { fromDb, startOfMonth, todayIn } from "@/lib/dates";
import { ForbiddenError, NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { createTenant } from "@/server/lt/tenants";
import { createLease } from "@/server/lt/leases";
import { invoiceReminders, sendDueReminders, sendInvoiceReminder, updateReminderSettings } from "@/server/lt/reminders";
import { discardHeld, emailOverview, sendAllHeld, sendHeld, sendTestEmail } from "@/server/email-admin";
import { buildWorld, signIn } from "../support/fixtures";

let w: Awaited<ReturnType<typeof buildWorld>>;
let owner: StaffContext;
let manager: StaffContext;
let leaseId = "";
let invoiceId = "";
const today = todayIn("America/New_York");

beforeAll(async () => {
  w = await buildWorld();
  ({ ctx: owner } = await signIn(w.owner.id));
  ({ ctx: manager } = await signIn(w.managerA.id));
  const a = await createTenant(owner, { firstName: "Oli", lastName: "Outbox", phone: "215-555-0161", email: "oli@example.com" });
  const b = await createTenant(owner, { firstName: "Bea", lastName: "Outbox", phone: "215-555-0162", email: "bea@example.com" });
  leaseId = (await createLease(owner, { unitId: w.unitA.id, tenantIds: [a.id, b.id], startDate: startOfMonth(today), endDate: "2099-12-31", rent: "1100", dueDay: 1 })).leaseId;
  await updateReminderSettings(owner, { enabled: true, review: true, daysBefore: 3, overdueDays: "1" });
});

const held = () => db.outboundEmail.findMany({ where: { companyId: w.company.id, status: "held" }, orderBy: { to: "asc" } });

describe("review before sending", () => {
  it("automatic reminders wait in the Outbox instead of going out", async () => {
    const inv = await db.invoice.findFirstOrThrow({ where: { leaseId, kind: "rent", dueDate: { gt: new Date(`${today}T00:00:00Z`) } }, orderBy: { dueDate: "asc" } });
    invoiceId = inv.id;
    memoryOutbox.length = 0;
    const at = new Date(`${fromDb(inv.dueDate)}T17:00:00Z`);
    await sendDueReminders(at);
    await sendDueReminders(at);
    expect(memoryOutbox.filter((m) => ["oli@example.com", "bea@example.com"].includes(m.to))).toHaveLength(0);
    const rows = await held();
    expect(rows.map((r) => r.to)).toEqual(["bea@example.com", "oli@example.com"]);
    expect(rows[0].heldText).toContain("Hi Bea");
    expect((await invoiceReminders(owner, inv.id)).every((r) => r.held && !r.delivered)).toBe(true);
    expect((await emailOverview(owner)).held).toHaveLength(2);
  });

  it("Send Reminder by staff still goes out right away", async () => {
    memoryOutbox.length = 0;
    await sendInvoiceReminder(owner, invoiceId);
    expect(memoryOutbox.map((m) => m.to).sort()).toEqual(["bea@example.com", "oli@example.com"]);
  });

  it("sends an edited email once and marks the reminder delivered", async () => {
    const [bea] = await held();
    memoryOutbox.length = 0;
    await sendHeld(owner, bea.id, { subject: "Rent reminder (from Dad)", text: "Hi Bea,\n\nRent is due on the 1st.\n\nhttps://pay.example.com/x", edited: true });
    expect(memoryOutbox).toHaveLength(1);
    expect(memoryOutbox[0]).toMatchObject({ to: "bea@example.com", subject: "Rent reminder (from Dad)" });
    expect(memoryOutbox[0].html).toContain('<a href="https://pay.example.com/x">');
    const row = await db.outboundEmail.findUniqueOrThrow({ where: { id: bea.id } });
    expect(row).toMatchObject({ status: "sent", heldText: null, heldHtml: null, decidedById: w.owner.id });
    expect((await db.reminderLog.findUniqueOrThrow({ where: { dedupeKey: row.reminderKey! } })).delivered).toBe(true);
    await expect(sendHeld(owner, bea.id, { subject: "x", text: "x" })).rejects.toBeInstanceOf(NotFoundError);
    expect(memoryOutbox).toHaveLength(1);
  });

  it("discards, and the database keeps no body outside the Outbox", async () => {
    const [oli] = await held();
    await discardHeld(owner, oli.id);
    expect(await db.outboundEmail.findUniqueOrThrow({ where: { id: oli.id } })).toMatchObject({ status: "discarded", heldText: null });
    await expect(discardHeld(owner, oli.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(db.outboundEmail.update({ where: { id: oli.id }, data: { heldText: "secret link" } })).rejects.toThrow();
    expect(await sendAllHeld(owner)).toEqual({ sent: 0, failed: 0 });
  });
});

describe("the Email page", () => {
  it("test email goes to the signed-in person", async () => {
    memoryOutbox.length = 0;
    const r = await sendTestEmail(owner);
    expect(r.to).toBe("owner@test.dev");
    expect(memoryOutbox.at(-1)).toMatchObject({ to: "owner@test.dev", template: "test" });
  });

  it("needs settings permission, and stays within the company", async () => {
    await expect(emailOverview(manager)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(sendTestEmail(manager)).rejects.toBeInstanceOf(ForbiddenError);
    const other = await db.outboundEmail.create({ data: { to: "x@example.com", subject: "x", template: "x", driver: "memory", status: "held", heldText: "x" } });
    await expect(sendHeld(owner, other.id, { subject: "x", text: "x" })).rejects.toBeInstanceOf(NotFoundError);
    await db.outboundEmail.update({ where: { id: other.id }, data: { status: "discarded", heldText: null } });
  });
});
