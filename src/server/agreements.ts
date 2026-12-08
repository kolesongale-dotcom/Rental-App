import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { authorize, can } from "@/lib/permissions/authorize";
import { ForbiddenError, NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import { db } from "@/lib/db";
import { storage } from "@/lib/storage";
import type { Prisma } from "@/generated/prisma/client";
import { ValidationError } from "./errors";
import { readUpload, saveUpload } from "./files";

/**
 * The owner's own agreement files (D-072). Uploaded under Admin → Agreements, one set for
 * long-term leases and one for short-term stays, and chosen per property (properties can be in
 * different states). A property without a choice uses the company default of that kind.
 * Files are never deleted: an agreement is retired, and leases and stays keep the file they got.
 */
type Tx = Prisma.TransactionClient;
export const AGREEMENT_KINDS = ["long_term", "short_term"] as const;
export type AgreementKindValue = (typeof AGREEMENT_KINDS)[number];
export const AGREEMENT_KIND_LABELS: Record<AgreementKindValue, string> = { long_term: "Long-term leases", short_term: "Short-term stays" };

/** Managing agreements is a company setting and covers every property. */
function requireManage(ctx: StaffContext) {
  authorize(ctx, "settings.manage");
  if (!ctx.propertyScope.all) throw new ForbiddenError();
}

export async function agreementSettings(ctx: StaffContext) {
  requireManage(ctx);
  const sdb = scopedDb(ctx);
  const [templates, properties] = await Promise.all([
    sdb.agreementTemplate.findMany({
      orderBy: [{ retiredAt: { sort: "asc", nulls: "first" } }, { createdAt: "desc" }],
      select: {
        id: true, kind: true, name: true, notes: true, isDefault: true, retiredAt: true, createdAt: true,
        file: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true } },
        _count: { select: { ltProperties: true, stProperties: true, stayAgreements: true } },
      },
    }),
    sdb.property.findMany({
      where: { deletedAt: null, status: { not: "archived" } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, state: true, ltAgreementId: true, stAgreementId: true, units: { where: { deletedAt: null }, select: { kind: true } } },
    }),
  ]);
  return {
    templates: templates.map((t) => ({ ...t, retiredAt: t.retiredAt?.toISOString() ?? null, createdAt: t.createdAt.toISOString(), used: t._count.ltProperties + t._count.stProperties })),
    properties: properties.map((p) => ({
      id: p.id,
      name: p.name,
      state: p.state,
      ltAgreementId: p.ltAgreementId,
      stAgreementId: p.stAgreementId,
      hasLongTerm: p.units.some((u) => u.kind !== "short_term"),
      hasShortTerm: p.units.some((u) => u.kind !== "long_term"),
    })),
  };
}
export type AgreementSettings = Awaited<ReturnType<typeof agreementSettings>>;

const nameField = z.string().trim().min(1, "Enter a name.").max(120, "Use 120 characters or fewer.");
export const templateFields = z.object({
  kind: z.enum(AGREEMENT_KINDS),
  name: nameField,
  notes: z.string().trim().max(500).optional().transform((v) => v || null),
  makeDefault: z.union([z.boolean(), z.string()]).optional().transform((v) => v === true || v === "true" || v === "on"),
});

/** Upload: a PDF or Word file. The first agreement of a kind becomes the default. */
export async function uploadAgreementTemplate(ctx: StaffContext, form: FormData, ip?: string) {
  requireManage(ctx);
  const fields = Object.fromEntries([...form.entries()].filter(([k, v]) => k !== "file" && typeof v === "string"));
  const d = templateFields.parse(fields);
  const up = await readUpload(form.get("file"));
  if (up.kind.ext !== "pdf" && up.kind.ext !== "doc" && up.kind.ext !== "docx") throw new ValidationError("Use a PDF or Word file.", "file");
  const file = await saveUpload(db, ctx.companyId, up, { userId: ctx.userId });
  const t = await db.$transaction(async (tx) => {
    const others = await tx.agreementTemplate.count({ where: { companyId: ctx.companyId, kind: d.kind, retiredAt: null } });
    const makeDefault = d.makeDefault || others === 0;
    if (makeDefault) await tx.agreementTemplate.updateMany({ where: { companyId: ctx.companyId, kind: d.kind, isDefault: true }, data: { isDefault: false } });
    return tx.agreementTemplate.create({
      data: { companyId: ctx.companyId, kind: d.kind, name: d.name, notes: d.notes, fileId: file.id, isDefault: makeDefault, createdById: ctx.userId },
      select: { id: true, isDefault: true },
    });
  });
  await audit({ action: "agreements.upload", actorId: ctx.userId, companyId: ctx.companyId, targetType: "agreement_template", targetId: t.id, meta: { kind: d.kind, name: d.name, file: up.name, bytes: up.bytes.byteLength, isDefault: t.isDefault }, ip });
  return t;
}

async function liveTemplate(ctx: StaffContext, id: string) {
  const t = await scopedDb(ctx).agreementTemplate.findFirst({ where: { id }, select: { id: true, kind: true, name: true, isDefault: true, retiredAt: true } });
  if (!t) throw new NotFoundError();
  return t;
}

export const templateEdit = z.object({ name: nameField, notes: z.string().trim().max(500).optional().transform((v) => v || null) });

export async function updateAgreementTemplate(ctx: StaffContext, id: string, input: z.input<typeof templateEdit>, ip?: string) {
  requireManage(ctx);
  const v = templateEdit.parse(input);
  await liveTemplate(ctx, id);
  await db.agreementTemplate.update({ where: { id }, data: v });
  await audit({ action: "agreements.update", actorId: ctx.userId, companyId: ctx.companyId, targetType: "agreement_template", targetId: id, meta: v, ip });
}

export async function makeDefaultAgreement(ctx: StaffContext, id: string, ip?: string) {
  requireManage(ctx);
  const t = await liveTemplate(ctx, id);
  if (t.retiredAt) throw new ValidationError("A retired agreement can't be the default.");
  await db.$transaction(async (tx) => {
    await tx.agreementTemplate.updateMany({ where: { companyId: ctx.companyId, kind: t.kind, isDefault: true }, data: { isDefault: false } });
    await tx.agreementTemplate.update({ where: { id }, data: { isDefault: true } });
  });
  await audit({ action: "agreements.default", actorId: ctx.userId, companyId: ctx.companyId, targetType: "agreement_template", targetId: id, meta: { kind: t.kind, name: t.name }, ip });
}

/** Retire: no longer offered. Properties that named it go back to the default; past leases and stays keep their copy. */
export async function retireAgreement(ctx: StaffContext, id: string, ip?: string) {
  requireManage(ctx);
  const t = await liveTemplate(ctx, id);
  if (t.retiredAt) return;
  const cleared = await db.$transaction(async (tx) => {
    const a = await tx.property.updateMany({ where: { companyId: ctx.companyId, ltAgreementId: id }, data: { ltAgreementId: null } });
    const b = await tx.property.updateMany({ where: { companyId: ctx.companyId, stAgreementId: id }, data: { stAgreementId: null } });
    await tx.agreementTemplate.update({ where: { id }, data: { retiredAt: new Date(), isDefault: false } });
    return a.count + b.count;
  });
  await audit({ action: "agreements.retire", actorId: ctx.userId, companyId: ctx.companyId, targetType: "agreement_template", targetId: id, meta: { name: t.name, propertiesReset: cleared }, ip });
  return { propertiesReset: cleared };
}

export const assignInput = z.object({ kind: z.enum(AGREEMENT_KINDS), templateId: z.string().nullable() });

/** Choose a property's agreement of one kind; null goes back to the company default. */
export async function assignPropertyAgreement(ctx: StaffContext, propertyId: string, input: z.input<typeof assignInput>, ip?: string) {
  requireManage(ctx);
  const v = assignInput.parse(input);
  const prop = await scopedDb(ctx).property.findFirst({ where: { id: propertyId, deletedAt: null }, select: { id: true, name: true } });
  if (!prop) throw new NotFoundError();
  if (v.templateId) {
    const t = await liveTemplate(ctx, v.templateId);
    if (t.kind !== v.kind || t.retiredAt) throw new ValidationError("Choose a current agreement of that kind.", "templateId");
  }
  await db.property.update({ where: { id: propertyId }, data: v.kind === "long_term" ? { ltAgreementId: v.templateId } : { stAgreementId: v.templateId } });
  await audit({ action: "agreements.assign", actorId: ctx.userId, companyId: ctx.companyId, targetType: "property", targetId: propertyId, propertyId, meta: v, ip });
}

// ───────────────────────── Use ─────────────────────────

/** The agreement file a property uses for one kind: its own choice, else the company default. */
export async function agreementFor(tx: Tx, propertyId: string, kind: AgreementKindValue) {
  const p = await tx.property.findUniqueOrThrow({ where: { id: propertyId }, select: { companyId: true, ltAgreementId: true, stAgreementId: true } });
  const chosen = kind === "long_term" ? p.ltAgreementId : p.stAgreementId;
  const select = { id: true, name: true, fileId: true, file: { select: { sha256: true } } } as const;
  const t =
    (chosen ? await tx.agreementTemplate.findFirst({ where: { id: chosen, retiredAt: null }, select }) : null) ??
    (await tx.agreementTemplate.findFirst({ where: { companyId: p.companyId, kind, isDefault: true, retiredAt: null }, select }));
  return t ? { id: t.id, name: t.name, fileId: t.fileId, sha256: t.file.sha256 } : null;
}

/**
 * When a lease starts (new, renewed or moved), attach the property's long-term agreement as a
 * lease document shared with the tenant. The document points at the same stored file.
 */
export async function attachLeaseAgreement(tx: Tx, lease: { id: string; companyId: string; propertyId: string }, userId: string | null) {
  const t = await agreementFor(tx, lease.propertyId, "long_term");
  if (!t) return null;
  return tx.document.create({
    data: { companyId: lease.companyId, propertyId: lease.propertyId, leaseId: lease.id, fileId: t.fileId, type: "lease_agreement", title: t.name, sharedWithTenant: true, uploadedById: userId },
    select: { id: true },
  });
}

/** Staff may open an agreement file if they manage agreements, or can see a stay that carries it. */
export async function agreementFileForStaff(ctx: StaffContext, fileId: string) {
  const t = can(ctx, "settings.manage") && ctx.propertyScope.all ? await scopedDb(ctx).agreementTemplate.findFirst({ where: { fileId }, select: { id: true } }) : null;
  const viaStay = !t && can(ctx, "reservations.view") ? await scopedDb(ctx).stayAgreement.findFirst({ where: { fileId }, select: { id: true } }) : null;
  if (!t && !viaStay) return null;
  return readStoredFile(fileId);
}

export async function readStoredFile(fileId: string) {
  const f = await db.storedFile.findUniqueOrThrow({ where: { id: fileId }, select: { storageKey: true, mimeType: true, originalName: true } });
  const bytes = await storage().get(f.storageKey);
  if (!bytes) throw new NotFoundError();
  return { bytes, mimeType: f.mimeType, name: f.originalName };
}

/** Used before a stored file's bytes are removed: agreement files are never removed. */
export async function fileHeldByAgreements(fileId: string) {
  const [a, b] = await Promise.all([db.agreementTemplate.count({ where: { fileId } }), db.stayAgreement.count({ where: { fileId } })]);
  return a + b > 0;
}
