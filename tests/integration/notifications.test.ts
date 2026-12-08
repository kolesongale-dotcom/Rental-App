/**
 * In-app notifications (D-084): staff notices always land under the bell and are emailed only
 * when asked for; tenants and guests get an in-app copy of every email; the hourly job sends
 * each scheduled notice once, and the weekly report only on Wednesdays.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { inAppText, memoryOutbox } from "@/lib/mail";
import { addDays, startOfMonth, todayIn } from "@/lib/dates";
import type { StaffContext } from "@/lib/permissions/context";
import type { TenantContext } from "@/lib/auth/tenant-session";
import { createTenant } from "@/server/lt/tenants";
import { createLease } from "@/server/lt/leases";
import { verifyPayment } from "@/server/lt/payments";
import { chargeLateFees } from "@/server/lt/late-fees";
import { sendInvoiceReminder } from "@/server/lt/reminders";
import { changeTicketStatus } from "@/server/lt/maintenance";
import { openRequest, reportPayment } from "@/server/portal/data";
import { changeReservation } from "@/server/st/reservations";
import { getTrip, requestQuote, reserve } from "@/server/stay/site";
import { runNoticeJob, weeklyMoves } from "@/server/notices-job";
import { staffInbox, staffOpen, staffReadAll, tenantInbox } from "@/server/inbox";
import { buildWorld, signIn } from "../support/fixtures";

let w: Awaited<ReturnType<typeof buildWorld>>;
let owner: StaffContext;
let manager: StaffContext;
const today = todayIn("America/New_York");
let ipN = 0;
const ip = () => `10.9.4.${++ipN % 250}`;

let tia = ""; // tenant with an email
let ned = ""; // tenant without one
let leaseId = "";
let tc: TenantContext;
const notices = (where: object) => db.notification.findMany({ where, orderBy: { createdAt: "asc" } });

/** A morning hour in New York on the given date (13:00Z is 8 or 9 a.m.). */
const morning = (d: string, hourUtc = 15) => new Date(`${d}T${String(hourUtc).padStart(2, "0")}:00:00Z`);
function nextWeekday(day: number) {
  let d = today;
  while (new Date(`${d}T12:00:00Z`).getUTCDay() !== day) d = addDays(d, 1);
  return d;
}

beforeAll(async () => {
  w = await buildWorld();
  ({ ctx: owner } = await signIn(w.owner.id));
  ({ ctx: manager } = await signIn(w.managerA.id));
  tia = (await createTenant(owner, { firstName: "Tia", lastName: "Tenant", phone: "215-555-0171", email: "tia.n@example.com" })).id;
  ned = (await createTenant(owner, { firstName: "Ned", lastName: "Nomail", phone: "215-555-0172" })).id;
  leaseId = (await createLease(owner, { unitId: w.unitA.id, tenantIds: [tia, ned], startDate: startOfMonth(today), endDate: addDays(today, 20), rent: "1000" })).leaseId;
  tc = { tenantId: tia, companyId: w.company.id, accountId: "acct", sessionId: "s", name: "Tia Tenant", firstName: "Tia", email: "tia.n@example.com", companyName: "Test Co" } as TenantContext;
  const u = await db.unit.create({ data: { propertyId: w.propA.id, name: "Notice Cottage", slug: "notice-cottage", kind: "short_term", capacity: 4 } });
  await db.listing.create({ data: { companyId: w.company.id, propertyId: w.propA.id, unitId: u.id, title: "Notice Cottage", slug: "notice-cottage", status: "published", bookingMode: "instant", minStay: 1, advanceNoticeHours: 0, baseNightlyCents: 10_000 } });
});

describe("staff notices", () => {
  it("land in the app for everyone who should know, and are emailed only when asked for", async () => {
    memoryOutbox.length = 0;
    const p = await reportPayment(tc, { leaseId, amount: "200", receivedOn: today, method: "zelle" }, null);
    const rows = await notices({ kind: "tenant_payment" });
    const to = rows.map((r) => r.userId).sort();
    expect(to).toEqual([w.owner.id, w.managerA.id].sort());
    expect(rows[0]).toMatchObject({ audience: "staff", href: `/lt/payments/${p.id}`, emailed: false });
    expect(memoryOutbox.filter((m) => m.template === "staff_tenant_payment")).toHaveLength(0);
    // Staff without the permission, or without access to the property, don't get it.
    expect(rows.some((r) => r.userId === w.staffNone.id)).toBe(false);
  });

  it("are emailed too for the kinds a person ticked", async () => {
    await db.user.update({ where: { id: w.owner.id }, data: { emailNotices: ["urgent_repair", "repair_request"] } });
    memoryOutbox.length = 0;
    await openRequest(tc, { leaseId, title: "Leak under sink", description: "Dripping.", urgent: "false" }, []);
    await openRequest(tc, { leaseId, title: "No heat", description: "", urgent: "true" }, []);
    expect(memoryOutbox.filter((m) => m.to === "owner@test.dev").map((m) => m.template).sort()).toEqual(["staff_repair_request", "staff_urgent_repair"]);
    // The manager kept the default: urgent repairs only.
    expect(memoryOutbox.filter((m) => m.to === "manager@test.dev").map((m) => m.template)).toEqual(["staff_urgent_repair"]);
    const urgent = await notices({ kind: "urgent_repair", userId: w.managerA.id });
    expect(urgent).toHaveLength(1);
    expect(urgent[0].title).toBe("Urgent repair request: No heat");
  });

  it("the bell lists them, opening one marks it read, and nobody can open someone else's", async () => {
    const box = await staffInbox(manager);
    expect(box.unread).toBeGreaterThanOrEqual(3);
    const first = box.items[0];
    expect(await staffOpen(owner, first.id)).toBeNull();
    expect(await staffOpen(manager, first.id)).toBe(first.href);
    expect((await staffInbox(manager)).unread).toBe(box.unread - 1);
    await staffReadAll(manager);
    expect((await staffInbox(manager)).unread).toBe(0);
  });
});

describe("tenants", () => {
  it("hear when a payment is confirmed or questioned, in the portal and by email", async () => {
    const pending = await db.payment.findFirstOrThrow({ where: { leaseId, status: "pending" } });
    memoryOutbox.length = 0;
    await verifyPayment(owner, pending.id, { decision: "reject", reason: "Nothing arrived in Zelle." });
    const [q] = await notices({ tenantId: tia, kind: "payment_questioned" });
    expect(q.title).toBe("We couldn't confirm your payment of $200.00");
    expect(q.body).toContain("Reason: Nothing arrived in Zelle.");
    expect(q.emailed).toBe(true);
    expect(memoryOutbox.find((m) => m.to === "tia.n@example.com")?.template).toBe("tenant_payment_questioned");
    const again = await reportPayment(tc, { leaseId, amount: "150", receivedOn: today, method: "zelle" }, null);
    await verifyPayment(owner, again.id, { decision: "confirm" });
    expect((await notices({ tenantId: tia, kind: "payment_confirmed" }))[0].title).toBe("Payment confirmed: $150.00");
  });

  it("hear how their repair is going", async () => {
    const t = await db.maintenanceTicket.findFirstOrThrow({ where: { title: "No heat" } });
    await changeTicketStatus(owner, t.id, { status: "in_progress" });
    await changeTicketStatus(owner, t.id, { status: "resolved", resolutionNotes: "Replaced the thermostat." });
    const rows = await notices({ tenantId: tia, kind: "repair_update" });
    expect(rows.map((r) => r.title)).toEqual(["Repair started: No heat", "Repair done: No heat"]);
    expect(rows[1].body).toContain("Notes: Replaced the thermostat.");
  });

  it("see a copy of every reminder email, without its links", async () => {
    const inv = await db.invoice.findFirstOrThrow({ where: { leaseId, kind: "rent", status: { in: ["pending", "partial"] } } });
    await db.invoice.update({ where: { id: inv.id }, data: { paymentLinkUrl: "https://pay.example.com/secret-token" } });
    await sendInvoiceReminder(owner, inv.id);
    const [copy] = await notices({ tenantId: tia, kind: { startsWith: "email_rent_reminder" } });
    expect(copy).toMatchObject({ audience: "tenant", emailed: true, href: "/portal/billing" });
    expect(copy.body).not.toMatch(/https?:|secret-token|Hi Tia/);
    expect(copy.body).toContain("the link in the email");
    // Ned has no email, so no reminder and no copy.
    expect(await notices({ tenantId: ned, kind: { startsWith: "email_" } })).toHaveLength(0);
    const portal = await tenantInbox(tc);
    expect(portal.items.some((i) => i.id === copy.id)).toBe(true);
  });

  it("late fee: staff are told, a tenant with email gets the copy, one without gets it in the portal only", async () => {
    await db.company.update({ where: { id: w.company.id }, data: { lateFeeType: "flat", lateFeeAmount: 5_000, lateFeeGraceDays: 0, lateFeesSince: null } });
    // The lease started on the 1st, so its first rent is already past due.
    const inv = await db.invoice.findFirstOrThrow({ where: { leaseId, kind: "rent", status: { in: ["pending", "partial"] } }, orderBy: { dueDate: "asc" } });
    await chargeLateFees(morning(today, 18));
    const told = (await notices({ kind: "late_fee_charged" })).map((r) => r.userId);
    expect(told).toEqual(expect.arrayContaining([w.owner.id, w.managerA.id]));
    expect(told).not.toContain(w.staffNone.id); // no access to the property
    expect(await notices({ tenantId: tia, kind: "email_late_fee_notice" })).toHaveLength(1);
    const [nedFee] = await notices({ tenantId: ned, kind: "late_fee" });
    expect(nedFee).toMatchObject({ emailed: false, title: `Late fee added: $50.00 on invoice ${inv.number}` });
  });
});

describe("guests", () => {
  let token = "";
  let reservationId = "";
  it("their emails are kept on the trip page, without links", async () => {
    const { token: q } = await requestQuote("notice-cottage", { checkIn: addDays(today, 3), checkOut: addDays(today, 5), adults: 2 }, ip());
    const r = await reserve(q, { firstName: "Gia", lastName: "Guest", email: "gia@example.com", acceptTerms: true }, ip());
    reservationId = r.id;
    token = r.tripUrl.split("/stay/trips/")[1];
    const trip = await getTrip(token);
    expect(trip!.updates.map((u) => u.title)).toEqual([expect.stringMatching(/^Booked: Notice Cottage/)]);
    expect(trip!.updates[0].body).not.toMatch(/https?:|stay\/trips/);
    expect((await db.notification.findFirstOrThrow({ where: { reservationId } })).readAt).not.toBeNull();
  });

  it("a cancellation tells the other staff, not the person who did it", async () => {
    await changeReservation(owner, reservationId, { op: "cancel", reason: "Owner using the cottage.", notifyGuest: "true" });
    const rows = await notices({ kind: "booking_cancelled" });
    expect(rows.map((r) => r.userId)).toContain(w.managerA.id);
    expect(rows.map((r) => r.userId)).not.toContain(w.owner.id);
    expect(rows[0].body).toContain("Cancelled by Olive Owner. Reason: Owner using the cottage.");
    expect((await getTrip(token))!.updates.map((u) => u.title)[0]).toMatch(/^Cancelled: Notice Cottage/);
  });
});

describe("the hourly job", () => {
  it("sends each scheduled notice once", async () => {
    const now = morning(today);
    const first = await runNoticeJob(now);
    expect(first.rentOverdue).toBeGreaterThan(0);
    expect(first.leaseEnding).toBeGreaterThan(0);
    expect(first.leaseRenewal).toBe(2);
    const again = await runNoticeJob(now);
    expect(again).toMatchObject({ rentOverdue: 0, leaseEnding: 0, leaseRenewal: 0 });
    const [ending] = await notices({ kind: "lease_ending", userId: w.owner.id });
    expect(ending.title).toMatch(/^Lease ends in 20 days: Tia Tenant/);
    expect(ending.dedupeKey).toBe(`lease_ending:${leaseId}:30:${w.owner.id}`);
    const renewal = await notices({ kind: "lease_renewal" });
    expect(renewal.map((r) => r.tenantId).sort()).toEqual([tia, ned].sort());
  });

  it("warns a day before an unpaid stay is released", async () => {
    const { token: q } = await requestQuote("notice-cottage", { checkIn: addDays(today, 4), checkOut: addDays(today, 6), adults: 2 }, ip());
    const r = await reserve(q, { firstName: "Hal", lastName: "Hold", email: "hal@example.com", acceptTerms: true }, ip());
    const now = new Date();
    await db.reservation.update({ where: { id: r.id }, data: { paymentDueAt: new Date(now.getTime() - 3_600_000), releaseUnpaidAt: new Date(now.getTime() + 3 * 3_600_000) } });
    const told = (await runNoticeJob(now)).holdReleasing;
    expect(told).toBeGreaterThan(0);
    expect((await runNoticeJob(now)).holdReleasing).toBe(0);
    expect((await notices({ kind: "hold_releasing", userId: w.owner.id }))[0].href).toBe(`/st/reservations/${r.id}`);
  });

  it("sends the weekly report on Wednesday mornings only, for the next 7 days", async () => {
    const wed = nextWeekday(3);
    const thu = addDays(wed, 1);
    expect((await runNoticeJob(morning(thu))).weekly).toBe(0);
    expect((await runNoticeJob(new Date(`${wed}T10:00:00Z`))).weekly).toBe(0); // 5 or 6 a.m. in New York
    expect((await runNoticeJob(morning(wed))).weekly).toBeGreaterThan(0);
    expect((await runNoticeJob(morning(wed, 20))).weekly).toBe(0);
    const [mine] = await notices({ kind: "weekly_moves", userId: w.owner.id });
    expect(mine.title).toMatch(/^This week: /);
  });

  it("the weekly report lists check-ins and move-outs a person can see", async () => {
    const report = async (userId: string) => (await notices({ kind: "weekly_moves", userId, dedupeKey: { startsWith: `weekly_moves:${w.company.id}:${today}` } }))[0];
    await weeklyMoves(w.company.id, today);
    const own = await report(w.owner.id);
    expect(own.body).toMatch(/Guest check-ins:\n.*Hal Hold, Notice Cottage \(2 nights\)/);
    const mgr = await report(w.managerA.id);
    expect(mgr.body).toContain("Hal Hold");
    expect(await report(w.staffNone.id)).toBeDefined();
  });
});

describe("in-app text", () => {
  it("drops the greeting and links, and points at the email for buttons", () => {
    expect(inAppText("Hi Ann,\n\nPay soon. You can pay online with the link below.\n\nhttps://x.example/pay?t=1\n\nPay: https://x.example/p\nYour trip: https://x.example/t\n\nThanks")).toBe("Pay soon. You can pay online with the link in the email.\n\nThanks");
  });
});
