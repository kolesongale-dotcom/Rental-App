/**
 * Agreement files (D-072): upload rights and file types, defaults and per-property choices,
 * attaching to leases (shared with the tenant) and to stays (frozen with a fingerprint, opened by
 * the guest's trip link), retiring, file access, and the database guards.
 */
import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { storage } from "@/lib/storage";
import { addDays, startOfMonth, todayIn } from "@/lib/dates";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { createTenant } from "@/server/lt/tenants";
import { createLease } from "@/server/lt/leases";
import { deleteDocument, fileForStaff } from "@/server/lt/documents";
import { agreementSettings, assignPropertyAgreement, makeDefaultAgreement, retireAgreement, uploadAgreementTemplate } from "@/server/agreements";
import { requestQuote, reserve } from "@/server/stay/site";
import { getTripAgreement, reissueAgreement, tripAgreementFile } from "@/server/st/stay-ops";
import { buildWorld, signIn } from "../support/fixtures";

let w: Awaited<ReturnType<typeof buildWorld>>;
let owner: StaffContext;
let managerA: StaffContext;
const today = todayIn("America/New_York");
const pdf = (label: string) => new TextEncoder().encode(`%PDF-1.4\n% ${label}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n`);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
let ipN = 0;
const ip = () => `10.5.0.${++ipN % 250}`;

function form(fields: Record<string, string>, bytes: Uint8Array, name: string, type = "application/pdf") {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  f.set("file", new File([bytes as Uint8Array<ArrayBuffer>], name, { type }));
  return f;
}
const upload = (ctx: StaffContext, kind: string, name: string, extra: Record<string, string> = {}) => uploadAgreementTemplate(ctx, form({ kind, name, ...extra }, pdf(name), `${name}.pdf`));

beforeAll(async () => {
  w = await buildWorld();
  ({ ctx: owner } = await signIn(w.owner.id));
  ({ ctx: managerA } = await signIn(w.managerA.id));
});

describe("managing agreement files", () => {
  it("only someone with company settings on every property can upload; PDF or Word only", async () => {
    await expect(upload(managerA, "long_term", "Nope")).rejects.toThrow();
    await expect(uploadAgreementTemplate(owner, form({ kind: "long_term", name: "Pic" }, PNG, "pic.png", "image/png"))).rejects.toThrow(/PDF or Word/);
    await expect(agreementSettings(managerA)).rejects.toThrow();
  });

  it("the first of each kind becomes the default; making another default moves it", async () => {
    const a = await upload(owner, "long_term", "PA lease");
    expect(a.isDefault).toBe(true);
    const b = await upload(owner, "long_term", "NJ lease");
    expect(b.isDefault).toBe(false);
    await makeDefaultAgreement(owner, b.id);
    const s = await agreementSettings(owner);
    expect(s.templates.filter((t) => t.kind === "long_term" && t.isDefault).map((t) => t.id)).toEqual([b.id]);
    await makeDefaultAgreement(owner, a.id);
  });
});

describe("long-term: attached when a lease starts", () => {
  it("uses the property's choice, else the default, and shares it with the tenant", async () => {
    const s = await agreementSettings(owner);
    const nj = s.templates.find((t) => t.name === "NJ lease")!;
    const pa = s.templates.find((t) => t.name === "PA lease")!;
    await assignPropertyAgreement(owner, w.propA.id, { kind: "long_term", templateId: nj.id });
    await expect(assignPropertyAgreement(owner, w.propA.id, { kind: "short_term", templateId: nj.id })).rejects.toThrow(/current agreement of that kind/);

    const t = await createTenant(owner, { firstName: "Lea", lastName: "Sign", phone: "215-555-0199" });
    const { leaseId } = await createLease(owner, { unitId: w.unitA.id, tenantIds: [t.id], startDate: startOfMonth(today), endDate: "2099-12-31", rent: "900", dueDay: 1 });
    const doc = await db.document.findFirstOrThrow({ where: { leaseId, type: "lease_agreement" } });
    expect(doc).toMatchObject({ title: "NJ lease", sharedWithTenant: true, fileId: nj.file.id, propertyId: w.propA.id });

    // Property B has no choice: the default (PA) is used.
    const unitB = await db.unit.update({ where: { id: w.unitB.id }, data: { kind: "long_term" } });
    const t2 = await createTenant(owner, { firstName: "Bo", lastName: "Default", phone: "215-555-0198" });
    const b = await createLease(owner, { unitId: unitB.id, tenantIds: [t2.id], startDate: startOfMonth(today), endDate: "2099-12-31", rent: "900", dueDay: 1 });
    expect((await db.document.findFirstOrThrow({ where: { leaseId: b.leaseId, type: "lease_agreement" } })).fileId).toBe(pa.file.id);
  });

  it("deleting a lease's copy never removes the agreement file itself", async () => {
    const s = await agreementSettings(owner);
    const nj = s.templates.find((t) => t.name === "NJ lease")!;
    const doc = await db.document.findFirstOrThrow({ where: { fileId: nj.file.id, type: "lease_agreement" } });
    await deleteDocument(owner, doc.id);
    const f = await db.storedFile.findUniqueOrThrow({ where: { id: nj.file.id } });
    expect(await storage().get(f.storageKey)).not.toBeNull();
  });

  it("retiring clears property choices; they fall back to the default", async () => {
    const s = await agreementSettings(owner);
    const nj = s.templates.find((t) => t.name === "NJ lease")!;
    const r = await retireAgreement(owner, nj.id);
    expect(r?.propertiesReset).toBe(1);
    expect((await db.property.findUniqueOrThrow({ where: { id: w.propA.id } })).ltAgreementId).toBeNull();
    await expect(assignPropertyAgreement(owner, w.propA.id, { kind: "long_term", templateId: nj.id })).rejects.toThrow();
  });
});

describe("short-term: attached to the stay's agreement", () => {
  let token = "";
  let stFile = "";
  it("a confirmed stay's agreement carries the file and its fingerprint; the guest can open it", async () => {
    const u = await db.unit.create({ data: { propertyId: w.propA.id, name: "A-ST", slug: "a-st", kind: "short_term", capacity: 4 } });
    await db.listing.create({ data: { companyId: w.company.id, propertyId: w.propA.id, unitId: u.id, title: "Agreement Suite", slug: "agreement-suite", status: "published", bookingMode: "instant", minStay: 1, advanceNoticeHours: 0, baseNightlyCents: 10_000 } });
    const t = await upload(owner, "short_term", "Short stay terms");
    const { token: q } = await requestQuote("agreement-suite", { checkIn: addDays(today, 20), checkOut: addDays(today, 22), adults: 2 }, ip());
    const r = await reserve(q, { firstName: "Gia", lastName: "Guest", email: "gia@example.com", acceptTerms: true }, ip());
    token = r.tripUrl.split("/stay/trips/")[1];
    const a = await db.stayAgreement.findFirstOrThrow({ where: { reservationId: r.id }, include: { file: true } });
    stFile = a.fileId!;
    expect(a.templateId).toBe(t.id);
    expect(a.fileSha256).toBe(createHash("sha256").update(pdf("Short stay terms")).digest("hex"));
    expect(a.terms).toContain(`"Short stay terms" (SHA-256 ${a.fileSha256})`);
    const v = await getTripAgreement(token);
    expect(v?.agreement?.template?.name).toBe("Short stay terms");
    const f = await tripAgreementFile(token);
    expect(new TextDecoder().decode(f!.bytes)).toContain("Short stay terms");
    expect(await tripAgreementFile("not-a-real-token-aaaaaaaaaaaaaaaaaaaa")).toBeNull();
  });

  it("staff who can see the stay can open its file; a re-issue picks up a newer default", async () => {
    expect((await fileForStaff(managerA, stFile)).name).toBe("Short stay terms.pdf");
    const newer = await upload(owner, "short_term", "Short stay terms v2", { makeDefault: "true" });
    const r = await db.reservation.findFirstOrThrow({ where: { listing: { slug: "agreement-suite" } } });
    await reissueAgreement(owner, r.id);
    const current = await db.stayAgreement.findFirstOrThrow({ where: { reservationId: r.id, status: "pending" } });
    expect(current).toMatchObject({ version: 2, templateId: newer.id });
  });

  it("someone who can't see the property can't open its files", async () => {
    const s = await agreementSettings(owner);
    const pa = s.templates.find((t) => t.name === "PA lease")!;
    await expect(fileForStaff(managerA, pa.file.id)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("database guards", () => {
  it("agreement files are never deleted and their file and kind can't change", async () => {
    const t = await db.agreementTemplate.findFirstOrThrow({ where: { name: "PA lease" } });
    await expect(db.agreementTemplate.delete({ where: { id: t.id } })).rejects.toThrow(/kept as a record/);
    await expect(db.agreementTemplate.update({ where: { id: t.id }, data: { kind: "short_term" } })).rejects.toThrow(/cannot change/);
  });

  it("a property can't name a retired agreement or one of the wrong kind", async () => {
    const retired = await db.agreementTemplate.findFirstOrThrow({ where: { name: "NJ lease" } });
    await expect(db.property.update({ where: { id: w.propB.id }, data: { ltAgreementId: retired.id } })).rejects.toThrow(/current long-term/);
    const st = await db.agreementTemplate.findFirstOrThrow({ where: { kind: "short_term", retiredAt: null } });
    await expect(db.property.update({ where: { id: w.propB.id }, data: { ltAgreementId: st.id } })).rejects.toThrow(/current long-term/);
  });

  it("a stay agreement's attached file is frozen", async () => {
    const a = await db.stayAgreement.findFirstOrThrow({ where: { fileId: { not: null } } });
    await expect(db.stayAgreement.update({ where: { id: a.id }, data: { fileSha256: "0".repeat(64) } })).rejects.toThrow(/cannot change/);
  });
});
