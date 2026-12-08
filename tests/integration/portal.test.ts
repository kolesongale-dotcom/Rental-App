/**
 * Tenant portal: invite → set password → sign in; sessions stay separate
 * from staff; a tenant sees only their own leases, invoices, payments,
 * requests and shared documents; reported payments wait for review.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { memoryOutbox } from "@/lib/mail";
import { startOfMonth, todayIn } from "@/lib/dates";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { contextFromToken } from "@/lib/auth/session";
import { TENANT_COOKIE, tenantContextFromToken, type TenantContext } from "@/lib/auth/tenant-session";
import { createTenant } from "@/server/lt/tenants";
import { createLease } from "@/server/lt/leases";
import { uploadDocument } from "@/server/lt/documents";
import { verifyPayment } from "@/server/lt/payments";
import { disablePortal, inviteToPortal, portalAccess, portalLogin, portalTokenInfo, requestPortalReset, redeemPortalToken } from "@/server/portal/auth";
import { openRequest, portalDocuments, portalFile, portalHome, portalInvoice, portalInvoices, portalPayments, portalTicket, portalTickets, reportPayment } from "@/server/portal/data";
import { GET as portalDownload } from "@/app/portal/files/[id]/route";
import { GET as staffDownload } from "@/app/api/files/[id]/route";
import { createUnit } from "@/server/portfolio";
import { buildWorld, signIn } from "../support/fixtures";
import { jar } from "../support/setup";

let w: Awaited<ReturnType<typeof buildWorld>>;
let owner: StaffContext;
let managerA: StaffContext;
let ann: string; // tenant on lease A (portal user)
let bob: string; // tenant on lease B (another household)
let leaseA: string;
let leaseB: string;
let annCtx: TenantContext;
let annToken: string;
const today = todayIn("America/New_York");
const PDF = new TextEncoder().encode("%PDF-1.4\n%%EOF\n");
const meta = { ip: "203.0.113.9", userAgent: "vitest" };
const linkToken = (path: string) => memoryOutbox.at(-1)!.text.match(new RegExp(`${path}/([\\w-]+)`))![1];

async function signInAnn(password = "a-strong-passphrase-1") {
  jar.clear();
  const r = await portalLogin({ email: "ANN@example.com", password, remember: false, ...meta });
  expect(r.ok).toBe(true);
  annToken = jar.get(TENANT_COOKIE)!;
  annCtx = (await tenantContextFromToken(annToken))!;
}

beforeAll(async () => {
  w = await buildWorld();
  ({ ctx: owner } = await signIn(w.owner.id));
  ({ ctx: managerA } = await signIn(w.managerA.id));
  ann = (await createTenant(owner, { firstName: "Ann", lastName: "Portal", phone: "215-555-0140", email: "ann@example.com" })).id;
  bob = (await createTenant(owner, { firstName: "Bob", lastName: "Other", phone: "609-555-0141", email: "bob@example.com" })).id;
  leaseA = (await createLease(owner, { unitId: w.unitA.id, tenantIds: [ann], startDate: startOfMonth(today), endDate: "2099-12-31", rent: "1200" })).leaseId;
  const unitB2 = await createUnit(owner, w.propB.id, { name: "B2", status: "available" });
  leaseB = (await createLease(owner, { unitId: unitB2.id, tenantIds: [bob], startDate: startOfMonth(today), endDate: "2099-12-31", rent: "900" })).leaseId;
});

describe("portal sign-in", () => {
  it("staff invite, tenant sets a password from the link, then signs in", async () => {
    expect((await portalAccess(owner, ann)).status).toBe("none");
    const r = await inviteToPortal(owner, ann);
    expect(r).toMatchObject({ email: "ann@example.com", sent: true });
    expect(memoryOutbox.at(-1)).toMatchObject({ to: "ann@example.com", template: "tenant_portal_invite" });
    const token = linkToken("/portal/accept");
    expect(await portalTokenInfo(token, "invite")).toMatchObject({ firstName: "Ann" });
    expect(await portalTokenInfo(token, "reset")).toBeNull();
    jar.clear();
    expect(await redeemPortalToken(token, "invite", "a-strong-passphrase-1", meta)).toBe(true);
    expect(jar.has(TENANT_COOKIE)).toBe(true);
    expect(await redeemPortalToken(token, "invite", "another-passphrase-2", meta)).toBe(false); // links work once
    expect((await portalAccess(owner, ann)).status).toBe("active");
    await signInAnn();
    expect(annCtx).toMatchObject({ tenantId: ann, firstName: "Ann" });
    expect(await portalLogin({ email: "ann@example.com", password: "wrong-password", remember: false, ...meta })).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("re-inviting an active tenant is refused; a missing email is explained; manager A can't invite Property B tenants", async () => {
    await expect(inviteToPortal(owner, ann)).rejects.toThrow(/already uses the portal/);
    const noEmail = (await createTenant(owner, { firstName: "No", lastName: "Mail", phone: "215-555-0142" })).id;
    await expect(inviteToPortal(owner, noEmail)).rejects.toThrow(/Add an email/);
    await expect(inviteToPortal(managerA, bob)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("staff and tenant sessions never stand in for each other", async () => {
    expect(await contextFromToken(annToken)).toBeNull();
    const { token: staffToken } = await signIn(w.owner.id);
    expect(await tenantContextFromToken(staffToken)).toBeNull();
    const res = await staffDownload(new NextRequest("http://localhost:3100/api/files/x", { headers: { cookie: `${TENANT_COOKIE}=${annToken}` } }), { params: Promise.resolve({ id: "x" }) });
    expect(res.status).toBe(401);
  });

  it("password reset by email works once", async () => {
    await requestPortalReset("ann@example.com", "203.0.113.10");
    const token = linkToken("/portal/reset");
    expect(await redeemPortalToken(token, "reset", "a-new-passphrase-3", meta)).toBe(true);
    expect(await redeemPortalToken(token, "reset", "x-another-passphrase", meta)).toBe(false);
    await signInAnn("a-new-passphrase-3");
  });
});

describe("what a tenant sees", () => {
  it("home and invoices show only their own lease", async () => {
    const home = await portalHome(annCtx);
    expect(home.leases.map((l) => l.id)).toEqual([leaseA]);
    expect(home.balanceCents).toBeGreaterThan(0);
    const invoices = await portalInvoices(annCtx);
    expect(invoices.length).toBeGreaterThan(0);
    const bobsInvoice = await db.invoice.findFirstOrThrow({ where: { leaseId: leaseB } });
    await expect(portalInvoice(annCtx, bobsInvoice.id)).rejects.toBeInstanceOf(NotFoundError);
    expect((await portalInvoice(annCtx, invoices.at(-1)!.id)).lines.length).toBeGreaterThan(0);
  });

  it("reports a payment with proof; it waits for review and staff can confirm it", async () => {
    const inv = (await portalInvoices(annCtx)).find((i) => i.balanceCents > 0)!;
    const proof = new File([PDF], "zelle.pdf", { type: "application/pdf" });
    const p = await reportPayment(annCtx, { leaseId: leaseA, invoiceId: inv.id, amount: "100", receivedOn: today, method: "zelle", reference: "ZL-1" }, proof);
    const row = await db.payment.findUniqueOrThrow({ where: { id: p.id }, include: { documents: true } });
    expect(row).toMatchObject({ status: "pending", source: "tenant", tenantId: ann, recordedById: null });
    expect(row.documents).toHaveLength(1);
    expect((await portalPayments(annCtx)).find((x) => x.id === p.id)?.status).toBe("pending");
    expect((await portalHome(annCtx)).pending.count).toBe(1);
    await expect(reportPayment(annCtx, { leaseId: leaseB, amount: "10", receivedOn: today, method: "zelle" }, null)).rejects.toBeInstanceOf(NotFoundError);
    await verifyPayment(owner, p.id, { decision: "confirm" });
    expect((await portalPayments(annCtx)).find((x) => x.id === p.id)?.status).toBe("confirmed");
  });

  it("opens a repair request with a photo; sees only their own requests and none of the staff details", async () => {
    const t = await openRequest(annCtx, { leaseId: leaseA, title: "Bathroom fan is loud", description: "Rattles when on.", urgent: "false" }, [
      new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])], "fan.png"),
    ]);
    const row = await db.maintenanceTicket.findUniqueOrThrow({ where: { id: t.id }, include: { documents: true } });
    expect(row).toMatchObject({ reportedByTenantId: ann, leaseId: leaseA, status: "reported", priority: "medium", createdById: null });
    expect(row.documents[0]).toMatchObject({ type: "photo" });
    const detail = await portalTicket(annCtx, t.id);
    expect(detail).not.toHaveProperty("costCents");
    expect(detail).not.toHaveProperty("assigneeId");
    const bobsTicket = await db.maintenanceTicket.create({
      data: { companyId: w.company.id, propertyId: w.propB.id, reference: "MNT-X-1", title: "Bob's leak", priority: "low" },
    });
    expect((await portalTickets(annCtx)).map((x) => x.id)).not.toContain(bobsTicket.id);
    await expect(portalTicket(annCtx, bobsTicket.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(openRequest(annCtx, { leaseId: leaseB, title: "x" }, [])).rejects.toBeInstanceOf(NotFoundError);
  });

  it("documents: only shared ones on their lease or profile, plus what they sent", async () => {
    const form = (fields: Record<string, string>, name: string) => {
      const f = new FormData();
      for (const [k, v] of Object.entries(fields)) f.set(k, v);
      f.set("file", new File([PDF], name));
      return f;
    };
    const shared = await uploadDocument(owner, form({ ownerKind: "lease", ownerId: leaseA, type: "lease_agreement", sharedWithTenant: "true" }, "lease.pdf"));
    const internal = await uploadDocument(owner, form({ ownerKind: "lease", ownerId: leaseA, type: "notice" }, "internal.pdf"));
    const bobs = await uploadDocument(owner, form({ ownerKind: "lease", ownerId: leaseB, type: "lease_agreement", sharedWithTenant: "true" }, "bob.pdf"));
    const ids = (await portalDocuments(annCtx)).map((d) => d.id);
    expect(ids).toContain(shared.id);
    expect(ids).not.toContain(internal.id);
    expect(ids).not.toContain(bobs.id);
    expect((await portalDocuments(annCtx)).some((d) => d.fromMe)).toBe(true); // the payment proof and the photo
    const sharedFile = (await db.document.findUniqueOrThrow({ where: { id: shared.id } })).fileId;
    const bobsFile = (await db.document.findUniqueOrThrow({ where: { id: bobs.id } })).fileId;
    expect((await portalFile(annCtx, sharedFile)).name).toBe("lease.pdf");
    await expect(portalFile(annCtx, bobsFile)).rejects.toBeInstanceOf(NotFoundError);
    const get = (id: string, cookie?: string) => portalDownload(new NextRequest(`http://localhost:3100/portal/files/${id}`, { headers: cookie ? { cookie } : {} }), { params: Promise.resolve({ id }) });
    expect((await get(sharedFile, `${TENANT_COOKIE}=${annToken}`)).status).toBe(200);
    expect((await get(bobsFile, `${TENANT_COOKIE}=${annToken}`)).status).toBe(404);
    expect((await get(sharedFile)).status).toBe(401);
  });

  it("turning access off signs the tenant out", async () => {
    await disablePortal(owner, ann);
    expect(await tenantContextFromToken(annToken)).toBeNull();
    expect((await portalLogin({ email: "ann@example.com", password: "a-new-passphrase-3", remember: false, ...meta })).ok).toBe(false);
  });
});
