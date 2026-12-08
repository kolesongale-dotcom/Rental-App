/**
 * Documents and file downloads: only real PDF/JPG/PNG/Word files up to 10 MB,
 * access follows the owner (tenant, lease, property, ticket) and the property
 * scope, downloads 404 outside it, and delete removes the stored bytes.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { storage } from "@/lib/storage";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { todayIn } from "@/lib/dates";
import { createTenant } from "@/server/lt/tenants";
import { createLease } from "@/server/lt/leases";
import { createTicket } from "@/server/lt/maintenance";
import { deleteDocument, documentTable, fileForStaff, updateDocument, uploadDocument } from "@/server/lt/documents";
import { sniffFile } from "@/server/files";
import { createUnit } from "@/server/portfolio";
import { GET as download } from "@/app/api/files/[id]/route";
import { buildWorld, signIn } from "../support/fixtures";

let w: Awaited<ReturnType<typeof buildWorld>>;
let owner: StaffContext;
let managerA: StaffContext;
let ownerToken: string;
let managerToken: string;
let tenantA: string;
let leaseA: string;
let leaseB: string;
const today = todayIn("America/New_York");

const PDF = new TextEncoder().encode("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);

function form(fields: Record<string, string>, bytes: Uint8Array, name: string, type = "application/octet-stream") {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  f.set("file", new File([bytes as Uint8Array<ArrayBuffer>], name, { type }));
  return f;
}

const get = (fileId: string, token?: string) =>
  download(new NextRequest(`http://localhost:3100/api/files/${fileId}`, { headers: token ? { cookie: `rp_staff=${token}` } : {} }), {
    params: Promise.resolve({ id: fileId }),
  });

beforeAll(async () => {
  w = await buildWorld();
  ({ ctx: owner, token: ownerToken } = await signIn(w.owner.id));
  ({ ctx: managerA, token: managerToken } = await signIn(w.managerA.id));
  tenantA = (await createTenant(owner, { firstName: "Doc", lastName: "Holder", phone: "215-555-0120" })).id;
  leaseA = (await createLease(owner, { unitId: w.unitA.id, tenantIds: [tenantA], startDate: today, endDate: "2099-12-31", rent: "1000" })).leaseId;
  const tB = (await createTenant(owner, { firstName: "Bee", lastName: "Elsewhere", phone: "609-555-0121" })).id;
  const unitB2 = await createUnit(owner, w.propB.id, { name: "B2", status: "available" });
  leaseB = (await createLease(owner, { unitId: unitB2.id, tenantIds: [tB], startDate: today, endDate: "2099-12-31", rent: "900" })).leaseId;
});

describe("file checks", () => {
  it("knows real files by their first bytes", () => {
    expect(sniffFile(PDF, "lease.pdf")?.mime).toBe("application/pdf");
    expect(sniffFile(PNG, "x.jpg")?.mime).toBe("image/png"); // the content wins over the name
    expect(sniffFile(new TextEncoder().encode("<html>"), "evil.pdf")).toBeNull();
    expect(sniffFile(new Uint8Array([0x50, 0x4b, 3, 4]), "archive.zip")).toBeNull();
    expect(sniffFile(new Uint8Array([0x50, 0x4b, 3, 4]), "addendum.docx")?.ext).toBe("docx");
  });

  it("refuses fake, empty and oversized uploads", async () => {
    const fields = { ownerKind: "lease", ownerId: leaseA, type: "other" };
    await expect(uploadDocument(owner, form(fields, new TextEncoder().encode("<script>"), "x.pdf", "application/pdf"), undefined)).rejects.toThrow(/PDF, JPG, PNG or Word/);
    await expect(uploadDocument(owner, form(fields, new Uint8Array(), "x.pdf"))).rejects.toThrow(/Choose a file/);
    const big = new Uint8Array(10 * 1024 * 1024 + 1);
    big.set(PDF);
    await expect(uploadDocument(owner, form(fields, big, "big.pdf"))).rejects.toThrow(/10 MB/);
  });
});

describe("documents", () => {
  let leaseDoc: { id: string; fileId: string };

  it("uploads to a lease, lists it on the lease, tenant and property, and downloads it", async () => {
    const d = await uploadDocument(owner, form({ ownerKind: "lease", ownerId: leaseA, type: "lease_agreement", title: "Signed lease", sharedWithTenant: "true" }, PDF, "../../etc/lease (signed).pdf"));
    const row = await db.document.findUniqueOrThrow({ where: { id: d.id }, include: { file: true } });
    leaseDoc = { id: d.id, fileId: row.fileId };
    expect(row).toMatchObject({ propertyId: w.propA.id, leaseId: leaseA, sharedWithTenant: true, title: "Signed lease" });
    expect(row.file.originalName).toBe("lease (signed).pdf");
    expect(row.file.storageKey).not.toContain("lease");
    for (const [kind, id] of [["lease", leaseA], ["tenant", tenantA], ["property", w.propA.id]] as const) {
      const t = await documentTable(owner, kind, id, {});
      expect(t.data.map((x) => x.id)).toContain(d.id);
    }
    const res = await get(row.fileId, ownerToken);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toMatch(/^inline/);
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PDF);
  });

  it("a property or ticket document can't be shared with tenants", async () => {
    const p = await uploadDocument(owner, form({ ownerKind: "property", ownerId: w.propA.id, type: "insurance", sharedWithTenant: "true" }, PDF, "policy.pdf"));
    expect((await db.document.findUniqueOrThrow({ where: { id: p.id } })).sharedWithTenant).toBe(false);
    const t = await createTicket(owner, { propertyId: w.propA.id, unitId: w.unitA.id, title: "Water stain" });
    const photo = await uploadDocument(owner, form({ ownerKind: "ticket", ownerId: t.id, type: "photo" }, PNG, "stain.png"));
    await updateDocument(owner, photo.id, { title: "Stain on ceiling", type: "photo", sharedWithTenant: true });
    expect(await db.document.findUniqueOrThrow({ where: { id: photo.id } })).toMatchObject({ title: "Stain on ceiling", sharedWithTenant: false });
  });

  it("manager A can't list, open or upload Property B documents", async () => {
    const b = await uploadDocument(owner, form({ ownerKind: "lease", ownerId: leaseB, type: "notice" }, PDF, "notice.pdf"));
    const fileB = (await db.document.findUniqueOrThrow({ where: { id: b.id } })).fileId;
    await expect(documentTable(managerA, "lease", leaseB, {})).rejects.toBeInstanceOf(NotFoundError);
    await expect(fileForStaff(managerA, fileB)).rejects.toBeInstanceOf(NotFoundError);
    expect((await get(fileB, managerToken)).status).toBe(404);
    expect((await get(fileB)).status).toBe(401);
    await expect(uploadDocument(managerA, form({ ownerKind: "lease", ownerId: leaseB }, PDF, "x.pdf"))).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteDocument(managerA, b.id)).rejects.toBeInstanceOf(NotFoundError);
    expect((await get(leaseDoc.fileId, managerToken)).status).toBe(200); // Property A is fine
  });

  it("delete hides the document and removes the stored bytes", async () => {
    const file = await db.storedFile.findUniqueOrThrow({ where: { id: leaseDoc.fileId } });
    expect(await storage().get(file.storageKey)).not.toBeNull();
    await deleteDocument(owner, leaseDoc.id);
    expect(await storage().get(file.storageKey)).toBeNull();
    expect((await get(leaseDoc.fileId, ownerToken)).status).toBe(404);
    expect((await documentTable(owner, "lease", leaseA, {})).data.map((d) => d.id)).not.toContain(leaseDoc.id);
    const audit = await db.auditLog.findFirst({ where: { action: "documents.delete", targetId: leaseDoc.id } });
    expect(audit).not.toBeNull();
  });
});
