/**
 * Staff emails (D-076): who gets them (role permission + property access + their own setting),
 * one email per burst of guest messages, and the tenant payment and repair request emails.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { memoryOutbox } from "@/lib/mail";
import { addDays, startOfMonth, todayIn } from "@/lib/dates";
import type { StaffContext } from "@/lib/permissions/context";
import type { TenantContext } from "@/lib/auth/tenant-session";
import { createTenant } from "@/server/lt/tenants";
import { createLease } from "@/server/lt/leases";
import { requestQuote, reserve, sendGuestMessage } from "@/server/stay/site";
import { openRequest, reportPayment } from "@/server/portal/data";
import { staffRecipients } from "@/server/notify-staff";
import { buildWorld, signIn } from "../support/fixtures";

let w: Awaited<ReturnType<typeof buildWorld>>;
let owner: StaffContext;
const today = todayIn("America/New_York");
let ipN = 0;
const ip = () => `10.9.0.${++ipN % 250}`;
const sentTo = (template: string) => memoryOutbox.filter((m) => m.template === template).map((m) => m.to).sort();

async function listingOn(propertyId: string, slug: string) {
  const u = await db.unit.create({ data: { propertyId, name: slug, slug, kind: "short_term", capacity: 4 } });
  await db.listing.create({ data: { companyId: w.company.id, propertyId, unitId: u.id, title: slug, slug, status: "published", bookingMode: "instant", minStay: 1, advanceNoticeHours: 0, baseNightlyCents: 10_000 } });
}
async function book(slug: string, offset: number) {
  const { token } = await requestQuote(slug, { checkIn: addDays(today, offset), checkOut: addDays(today, offset + 2), adults: 2 }, ip());
  return reserve(token, { firstName: "Nia", lastName: "Notice", email: `nia${offset}@example.com`, acceptTerms: true }, ip());
}

const ALL = ["new_booking", "guest_message", "tenant_payment", "repair_request", "urgent_repair"] as const;

beforeAll(async () => {
  w = await buildWorld();
  ({ ctx: owner } = await signIn(w.owner.id));
  // D-084: email is opt-in per kind; these tests are about the emails.
  await db.user.updateMany({ where: { id: { in: [w.owner.id, w.managerA.id] } }, data: { emailNotices: [...ALL] } });
  await listingOn(w.propA.id, "notice-a");
  await listingOn(w.propB.id, "notice-b");
});

describe("who gets them", () => {
  it("staff with the permission and access to the property", async () => {
    const a = (await staffRecipients(w.company.id, w.propA.id, "new_booking")).map((u) => u.email).sort();
    const b = (await staffRecipients(w.company.id, w.propB.id, "new_booking")).map((u) => u.email).sort();
    expect(a).toContain("owner@test.dev");
    expect(a).toContain("manager@test.dev");
    expect(a).not.toContain("staff@test.dev");
    expect(b).toContain("owner@test.dev");
    expect(b).not.toContain("manager@test.dev");
  });

  it("a website booking emails them; turning it off stops it", async () => {
    memoryOutbox.length = 0;
    await book("notice-a", 20);
    expect(sentTo("staff_new_booking")).toEqual(expect.arrayContaining(["manager@test.dev", "owner@test.dev"]));
    expect(memoryOutbox.find((m) => m.template === "staff_new_booking")?.subject).toMatch(/^New booking: notice-a/);
    await db.user.update({ where: { id: w.owner.id }, data: { emailNotices: [] } });
    memoryOutbox.length = 0;
    await book("notice-a", 40);
    expect(sentTo("staff_new_booking")).not.toContain("owner@test.dev");
    await db.user.update({ where: { id: w.owner.id }, data: { emailNotices: [...ALL] } });
  });
});

describe("events", () => {
  it("guest messages: one email per burst", async () => {
    const r = await book("notice-b", 60);
    const token = r.tripUrl.split("/stay/trips/")[1];
    memoryOutbox.length = 0;
    await sendGuestMessage(token, { body: "Is there parking?" }, ip());
    await sendGuestMessage(token, { body: "Also, can we check in early?" }, ip());
    expect(sentTo("staff_guest_message")).toEqual(["owner@test.dev"]);
    expect(memoryOutbox.find((m) => m.template === "staff_guest_message")?.text).toContain("Is there parking?");
  });

  it("tenant payment reports and repair requests", async () => {
    const t = await createTenant(owner, { firstName: "Tia", lastName: "Tenant", phone: "215-555-0150", email: "tia@example.com" });
    const { leaseId } = await createLease(owner, { unitId: w.unitA.id, tenantIds: [t.id], startDate: startOfMonth(today), endDate: "2099-12-31", rent: "1000" });
    const tc = { tenantId: t.id, companyId: w.company.id, accountId: "acct", sessionId: "s", name: "Tia Tenant", firstName: "Tia", email: "tia@example.com", companyName: "Test Co" } as TenantContext;
    memoryOutbox.length = 0;
    await reportPayment(tc, { leaseId, amount: "250", receivedOn: today, method: "zelle", reference: "Z-9" }, null);
    expect(sentTo("staff_tenant_payment")).toEqual(expect.arrayContaining(["manager@test.dev", "owner@test.dev"]));
    expect(memoryOutbox.find((m) => m.template === "staff_tenant_payment")?.subject).toBe("Payment reported: $250.00 from Tia Tenant");
    await openRequest(tc, { leaseId, title: "Kitchen sink leaks", description: "Under the cabinet.", urgent: "true" }, []);
    const repair = memoryOutbox.find((m) => m.template === "staff_urgent_repair");
    expect(repair?.subject).toBe("Urgent repair request: Kitchen sink leaks");
    expect(repair?.text).toMatch(/\/lt\/maintenance\//);
  });
});
