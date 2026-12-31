/**
 * D-088: screens say truthfully whether an email went out, and a tenant or guest email that failed
 * can be sent again from Admin → Email. One-time sign-in links are never kept.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { inviteTenantPortalAction, sendReminderAction } from "@/app/(staff)/lt/actions";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { forgetOldFailedMail, memoryOutbox, sendMail } from "@/lib/mail";
import { startOfMonth, todayIn } from "@/lib/dates";
import { ForbiddenError, NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { discardHeld, emailOverview, sendAllHeld, sendHeld } from "@/server/email-admin";
import { createLease } from "@/server/lt/leases";
import { invoiceReminders } from "@/server/lt/reminders";
import { createTenant } from "@/server/lt/tenants";
import { inviteToPortal, portalAccess } from "@/server/portal/auth";
import { buildWorld, signIn } from "../support/fixtures";

let w: Awaited<ReturnType<typeof buildWorld>>;
let owner: StaffContext;
let manager: StaffContext;
let tenantId = "";
let invoiceId = "";
const today = todayIn("America/New_York");

beforeAll(async () => {
  w = await buildWorld();
  ({ ctx: manager } = await signIn(w.managerA.id));
  ({ ctx: owner } = await signIn(w.owner.id));
  const a = await createTenant(owner, { firstName: "Fay", lastName: "Failed", phone: "215-555-0171", email: "fay@example.com" });
  tenantId = a.id;
  const { leaseId } = await createLease(owner, { unitId: w.unitA.id, tenantIds: [a.id], startDate: startOfMonth(today), endDate: "2099-12-31", rent: "1100", dueDay: 1 });
  invoiceId = (await db.invoice.findFirstOrThrow({ where: { leaseId, kind: "rent" }, orderBy: { dueDate: "desc" } })).id;
});
beforeEach(() => void (memoryOutbox.length = 0));
afterEach(() => vi.restoreAllMocks());

const breakMail = () => vi.spyOn(memoryOutbox, "push").mockImplementation(() => { throw new Error("mail service down"); });
const mail = (over: object = {}) => ({ to: "fay@example.com", subject: "About your lease", template: "tenant_repair_update", text: "Hi Fay,\n\nThe plumber comes Friday.", html: "<p>The plumber comes Friday.</p>", ...over });
const latest = () => db.outboundEmail.findFirstOrThrow({ orderBy: { createdAt: "desc" } });
const failNow = async (over = {}, opts: object = { companyId: w.company.id }) => {
  const b = breakMail();
  expect(await sendMail(mail(over), opts)).toBe(false);
  b.mockRestore();
  return latest();
};

describe("what staff are told", () => {
  it("a portal invite that didn't go out says so, and the tenant page shows it until it's resent", async () => {
    const b = breakMail();
    expect(await inviteTenantPortalAction(tenantId)).toMatchObject({ ok: true, warn: true, message: expect.stringContaining("didn't go out") });
    expect(await portalAccess(owner, tenantId)).toMatchObject({ status: "invited", inviteFailed: true });
    // Its one-time link is not kept.
    expect(await latest()).toMatchObject({ template: "tenant_portal_invite", status: "failed", heldText: null, heldHtml: null });
    b.mockRestore();
    const r = await inviteTenantPortalAction(tenantId);
    expect(r).toMatchObject({ ok: true, message: "Portal invite sent." });
    expect(r.warn).toBeUndefined();
    expect((await portalAccess(owner, tenantId)).inviteFailed).toBe(false);
  });

  it("an email that was only written to the server log doesn't count as sent", async () => {
    const e = env();
    const was = e.MAIL_DRIVER;
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    e.MAIL_DRIVER = "log";
    try {
      expect((await inviteToPortal(owner, tenantId)).sent).toBe(false);
    } finally {
      e.MAIL_DRIVER = was;
    }
    expect((await portalAccess(owner, tenantId)).inviteFailed).toBe(true);
  });

  it("a failed rent reminder can be sent again, and is then marked delivered", async () => {
    const b = breakMail();
    expect(await sendReminderAction(invoiceId)).toMatchObject({ ok: true, warn: true, message: expect.stringMatching(/fay@example\.com didn't go out/) });
    b.mockRestore();
    expect((await invoiceReminders(owner, invoiceId))[0].delivered).toBe(false);
    const [f] = (await emailOverview(owner)).failed;
    expect(f).toMatchObject({ to: "fay@example.com", error: "mail service down", text: expect.stringContaining("Hi Fay") });
    await sendHeld(owner, f.id, { subject: f.subject, text: f.text });
    expect(memoryOutbox).toHaveLength(1);
    expect((await invoiceReminders(owner, invoiceId))[0].delivered).toBe(true);
    expect(await db.outboundEmail.findUniqueOrThrow({ where: { id: f.id } })).toMatchObject({ status: "sent", error: null, heldText: null, heldHtml: null });
  });
});

describe("sending a failed email again", () => {
  it("keeps the text only for tenant and guest emails", async () => {
    expect((await failNow()).heldText).toContain("plumber");
    expect((await failNow({}, {})).heldText).toBeNull(); // no company: sign-in links
    expect((await failNow({ template: "staff_new_booking" })).heldText).toBeNull();
    expect((await failNow({ template: "test" })).heldText).toBeNull();
  });

  it("two clicks send it once, and a second failure can be retried", async () => {
    const f = await failNow();
    const b = breakMail();
    await expect(sendHeld(owner, f.id, { subject: f.subject, text: f.heldText! })).rejects.toThrow(/could not be sent/);
    b.mockRestore();
    const tries = await Promise.allSettled([1, 2].map(() => sendHeld(owner, f.id, { subject: f.subject, text: f.heldText! })));
    expect(tries.filter((t) => t.status === "fulfilled")).toHaveLength(1);
    expect(memoryOutbox).toHaveLength(1);
    expect(memoryOutbox[0].html).toBe("<p>The plumber comes Friday.</p>");
  });

  it("Send All leaves failed emails alone, and Discard forgets the text", async () => {
    const f = await failNow();
    await sendAllHeld(owner);
    expect(memoryOutbox).toHaveLength(0);
    await discardHeld(owner, f.id);
    expect(await db.outboundEmail.findUniqueOrThrow({ where: { id: f.id } })).toMatchObject({ status: "discarded", heldText: null });
    await expect(sendHeld(owner, f.id, { subject: "x", text: "x" })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("only with company settings, and only this company's emails", async () => {
    const f = await failNow();
    await expect(sendHeld(manager, f.id, { subject: "x", text: "x" })).rejects.toBeInstanceOf(ForbiddenError);
    const other = await db.company.create({ data: { name: "Other Co" } });
    const theirs = await failNow({}, { companyId: other.id });
    await expect(sendHeld(owner, theirs.id, { subject: "x", text: "x" })).rejects.toBeInstanceOf(NotFoundError);
    expect((await emailOverview(owner)).failed.map((x) => x.id)).not.toContain(theirs.id);
  });

  it("forgets the text after 30 days, and the database refuses one on a sent email", async () => {
    const f = await failNow();
    await db.outboundEmail.update({ where: { id: f.id }, data: { createdAt: new Date(Date.now() - 31 * 86_400_000) } });
    expect(await forgetOldFailedMail()).toBe(1);
    expect((await db.outboundEmail.findUniqueOrThrow({ where: { id: f.id } })).heldText).toBeNull();
    await expect(db.outboundEmail.update({ where: { id: f.id }, data: { status: "sent", heldText: "x" } })).rejects.toThrow();
  });
});
