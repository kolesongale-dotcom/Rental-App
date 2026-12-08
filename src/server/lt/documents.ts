import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { authorize, can } from "@/lib/permissions/authorize";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import { db } from "@/lib/db";
import { storage } from "@/lib/storage";
import type { DocumentType, Prisma } from "@/generated/prisma/client";
import { readUpload, saveUpload } from "../files";
import { paginate, tableParams } from "../table";
import { agreementFileForStaff, fileHeldByAgreements } from "../agreements";

/**
 * Documents (adapted from OpenKOS tenant documents + media, Apache-2.0),
 * attached to a tenant, a lease, a property or a maintenance ticket. Who may
 * see or change them follows the owner: viewing a tenant's documents needs
 * View tenants, uploading or deleting needs Edit tenants, and so on.
 */

export const OWNER_KINDS = ["tenant", "lease", "property", "ticket", "expense", "payment"] as const;
export type OwnerKind = (typeof OWNER_KINDS)[number];

const PERMS: Record<OwnerKind, { view: string; edit: string }> = {
  tenant: { view: "tenants.view", edit: "tenants.update" },
  lease: { view: "leases.view", edit: "leases.update" },
  property: { view: "properties.view", edit: "properties.update" },
  ticket: { view: "maintenance.view", edit: "maintenance.update" },
  expense: { view: "expenses.view", edit: "expenses.update" },
  // Proof a tenant sent with a payment they reported.
  payment: { view: "payments.view", edit: "payments.verify" },
};

export const DOCUMENT_TYPES = [
  "lease_agreement",
  "addendum",
  "id_document",
  "insurance",
  "notice",
  "inspection",
  "receipt",
  "photo",
  "other",
] as const satisfies readonly DocumentType[];

type Owner = { kind: OwnerKind; id: string; propertyId: string | null; tenantId: string | null; leaseId: string | null; ticketId: string | null; expenseId: string | null; paymentId: string | null };

/** Look the owner up through the property scope (404 when out of scope). */
async function resolveOwner(ctx: StaffContext, kind: OwnerKind, id: string): Promise<Owner> {
  const sdb = scopedDb(ctx);
  const base = { kind, id, tenantId: null, leaseId: null, ticketId: null, expenseId: null, paymentId: null };
  if (kind === "tenant") {
    const t = await sdb.tenant.findFirst({ where: { id }, select: { id: true } });
    if (!t) throw new NotFoundError();
    return { ...base, propertyId: null, tenantId: id };
  }
  if (kind === "lease") {
    const l = await sdb.lease.findFirst({ where: { id }, select: { propertyId: true } });
    if (!l) throw new NotFoundError();
    return { ...base, propertyId: l.propertyId, leaseId: id };
  }
  if (kind === "ticket") {
    const t = await sdb.maintenanceTicket.findFirst({ where: { id, deletedAt: null }, select: { propertyId: true } });
    if (!t) throw new NotFoundError();
    return { ...base, propertyId: t.propertyId, ticketId: id };
  }
  if (kind === "expense") {
    const e = await sdb.expense.findFirst({ where: { id }, select: { propertyId: true } });
    if (!e) throw new NotFoundError();
    return { ...base, propertyId: e.propertyId, expenseId: id };
  }
  if (kind === "payment") {
    const p = await sdb.payment.findFirst({ where: { id }, select: { propertyId: true } });
    if (!p) throw new NotFoundError();
    return { ...base, propertyId: p.propertyId, paymentId: id };
  }
  const p = await sdb.property.findFirst({ where: { id, deletedAt: null }, select: { id: true } });
  if (!p) throw new NotFoundError();
  return { ...base, propertyId: id };
}

type OwnerCols = { tenantId: string | null; leaseId: string | null; ticketId: string | null; expenseId: string | null; paymentId: string | null };
const ownerKindOf = (d: OwnerCols): OwnerKind =>
  d.tenantId ? "tenant" : d.leaseId ? "lease" : d.ticketId ? "ticket" : d.expenseId ? "expense" : d.paymentId ? "payment" : "property";

// ───────────────────────── Upload / change / delete ─────────────────────────

export const documentFields = z
  .object({
    ownerKind: z.enum(OWNER_KINDS),
    ownerId: z.string().min(1).max(40),
    type: z.enum(DOCUMENT_TYPES).default("other"),
    title: z
      .string()
      .trim()
      .max(120)
      .optional()
      .transform((v) => v || null),
    sharedWithTenant: z
      .union([z.boolean(), z.enum(["true", "false", "on", ""])])
      .optional()
      .transform((v) => v === true || v === "true" || v === "on"),
  })
  .strict();

/** Upload from a form: file + fields above. */
export async function uploadDocument(ctx: StaffContext, form: FormData, ip?: string) {
  const fields = Object.fromEntries([...form.entries()].filter(([k, v]) => k !== "file" && typeof v === "string"));
  const d = documentFields.parse(fields);
  const owner = await resolveOwner(ctx, d.ownerKind, d.ownerId);
  authorize(ctx, PERMS[owner.kind].edit, owner.propertyId ? { propertyId: owner.propertyId } : undefined);
  const up = await readUpload(form.get("file"));
  const sdb = scopedDb(ctx);
  const file = await saveUpload(sdb, ctx.companyId, up, { userId: ctx.userId });
  const doc = await sdb.document.create({
    data: {
      companyId: ctx.companyId,
      propertyId: owner.propertyId ?? undefined,
      tenantId: owner.tenantId,
      leaseId: owner.leaseId,
      ticketId: owner.ticketId,
      expenseId: owner.expenseId,
      paymentId: owner.paymentId,
      fileId: file.id,
      type: d.type,
      title: d.title ?? up.name,
      // Only tenant and lease documents can be shown in the tenant portal.
      sharedWithTenant: d.sharedWithTenant && (owner.kind === "tenant" || owner.kind === "lease"),
      uploadedById: ctx.userId,
    },
    select: { id: true },
  });
  await audit({
    action: "documents.upload",
    actorId: ctx.userId,
    companyId: ctx.companyId,
    targetType: "document",
    targetId: doc.id,
    propertyId: owner.propertyId ?? undefined,
    meta: { owner: owner.kind, ownerId: owner.id, type: d.type, name: up.name, bytes: up.bytes.byteLength },
    ip,
  });
  return doc;
}

async function editableDocument(ctx: StaffContext, id: string) {
  const d = await scopedDb(ctx).document.findFirst({
    where: { id, deletedAt: null },
    select: { id: true, propertyId: true, tenantId: true, leaseId: true, ticketId: true, expenseId: true, paymentId: true, title: true, fileId: true, file: { select: { storageKey: true } } },
  });
  if (!d) throw new NotFoundError();
  authorize(ctx, PERMS[ownerKindOf(d)].edit, d.propertyId ? { propertyId: d.propertyId } : undefined);
  return d;
}

export const documentUpdate = z
  .object({ title: z.string().trim().min(1, "Enter a name.").max(120), type: z.enum(DOCUMENT_TYPES), sharedWithTenant: z.boolean() })
  .strict();

export async function updateDocument(ctx: StaffContext, id: string, input: z.input<typeof documentUpdate>, ip?: string) {
  const v = documentUpdate.parse(input);
  const d = await editableDocument(ctx, id);
  const shareable = ownerKindOf(d) === "tenant" || ownerKindOf(d) === "lease";
  await scopedDb(ctx).document.update({ where: { id }, data: { title: v.title, type: v.type, sharedWithTenant: shareable && v.sharedWithTenant } });
  await audit({ action: "documents.update", actorId: ctx.userId, companyId: ctx.companyId, targetType: "document", targetId: id, propertyId: d.propertyId ?? undefined, meta: v, ip });
}

/** Delete: the file's bytes are removed from storage; the row stays (hidden) for the audit trail. */
export async function deleteDocument(ctx: StaffContext, id: string, ip?: string) {
  const d = await editableDocument(ctx, id);
  await scopedDb(ctx).document.update({ where: { id }, data: { deletedAt: new Date(), sharedWithTenant: false } });
  const stillUsed = await db.document.count({ where: { fileId: d.fileId, deletedAt: null } });
  if (!stillUsed && !(await fileHeldByAgreements(d.fileId))) await storage().delete(d.file.storageKey);
  await audit({ action: "documents.delete", actorId: ctx.userId, companyId: ctx.companyId, targetType: "document", targetId: id, propertyId: d.propertyId ?? undefined, meta: { title: d.title }, ip });
}

// ───────────────────────── Lists and downloads ─────────────────────────

export const documentListParams = tableParams(["title", "type", "uploaded", "size"] as const, "-uploaded");

const docInclude = {
  file: { select: { id: true, mimeType: true, sizeBytes: true, originalName: true } },
  tenant: { select: { id: true, firstName: true, lastName: true } },
  lease: { select: { id: true, reference: true } },
  ticket: { select: { id: true, reference: true } },
  expense: { select: { id: true, vendor: true, incurredOn: true } },
  payment: { select: { id: true, number: true } },
} satisfies Prisma.DocumentInclude;

function toDocumentRow(d: Prisma.DocumentGetPayload<{ include: typeof docInclude }>, names: Map<string, string>) {
  return {
    id: d.id,
    title: d.title,
    type: d.type,
    sharedWithTenant: d.sharedWithTenant,
    owner: ownerKindOf(d),
    attachedTo: d.tenant
      ? `${d.tenant.firstName} ${d.tenant.lastName}`
      : d.lease
        ? `Lease ${d.lease.reference}`
        : d.ticket
          ? `Ticket ${d.ticket.reference}`
          : d.expense
            ? `Expense${d.expense.vendor ? ` · ${d.expense.vendor}` : ""}`
            : d.payment
              ? `Payment ${d.payment.number}`
              : "Property",
    fileId: d.file.id,
    fileName: d.file.originalName,
    mimeType: d.file.mimeType,
    sizeBytes: d.file.sizeBytes,
    uploadedBy: d.uploadedById ? (names.get(d.uploadedById) ?? null) : null,
    createdAt: d.createdAt.toISOString(),
  };
}

export type DocumentRow = ReturnType<typeof toDocumentRow>;

/**
 * Documents for one owner. A property also lists its leases' and tickets'
 * documents; a tenant also lists the documents of their leases.
 */
export async function documentTable(ctx: StaffContext, kind: OwnerKind, ownerId: string, raw: Record<string, string>) {
  const owner = await resolveOwner(ctx, kind, ownerId);
  authorize(ctx, PERMS[kind].view);
  const p = documentListParams.parse(raw);
  const and: Prisma.DocumentWhereInput[] = [{ deletedAt: null }];
  if (kind === "property") and.push({ propertyId: ownerId });
  else if (kind === "tenant") and.push({ OR: [{ tenantId: ownerId }, { lease: { tenants: { some: { tenantId: ownerId } } } }] });
  else if (kind === "lease") and.push({ leaseId: ownerId });
  else if (kind === "ticket") and.push({ ticketId: ownerId });
  else if (kind === "expense") and.push({ expenseId: ownerId });
  else and.push({ paymentId: ownerId });
  // Linked documents are listed only when the user may see their owner too.
  const hidden = (Object.keys(PERMS) as OwnerKind[]).filter((k) => k !== kind && !can(ctx, PERMS[k].view));
  const notOwnedBy: Record<OwnerKind, Prisma.DocumentWhereInput> = {
    tenant: { tenantId: { not: null } },
    lease: { leaseId: { not: null } },
    ticket: { ticketId: { not: null } },
    expense: { expenseId: { not: null } },
    payment: { paymentId: { not: null } },
    property: { tenantId: null, leaseId: null, ticketId: null, expenseId: null, paymentId: null },
  };
  for (const k of hidden) and.push({ NOT: notOwnedBy[k] });
  const types = (raw.type ?? "").split(",").filter((t): t is DocumentType => (DOCUMENT_TYPES as readonly string[]).includes(t));
  if (types.length) and.push({ type: { in: types } });
  if (p.search) and.push({ OR: [{ title: { contains: p.search, mode: "insensitive" } }, { file: { originalName: { contains: p.search, mode: "insensitive" } } }] });
  const where: Prisma.DocumentWhereInput = { AND: and };
  const dir = p.sort.desc ? "desc" : "asc";
  const orderBy = {
    title: [{ title: dir }],
    type: [{ type: dir }, { createdAt: "desc" }],
    uploaded: [{ createdAt: dir }],
    size: [{ file: { sizeBytes: dir } }],
  }[p.sort.col] as Prisma.DocumentOrderByWithRelationInput[];
  const sdb = scopedDb(ctx);
  const [total, rows] = await Promise.all([
    sdb.document.count({ where }),
    sdb.document.findMany({ where, orderBy, skip: (p.page - 1) * p.per_page, take: p.per_page, include: docInclude }),
  ]);
  const ids = [...new Set(rows.map((r) => r.uploadedById).filter((x): x is string => !!x))];
  const users = ids.length ? await db.user.findMany({ where: { id: { in: ids }, memberships: { some: { companyId: ctx.companyId } } }, select: { id: true, name: true } }) : [];
  const names = new Map(users.map((u) => [u.id, u.name]));
  return {
    ...paginate(rows.map((r) => toDocumentRow(r, names)), total, p.page, p.per_page),
    sort: p.sort.raw,
    search: p.search,
    perPage: p.per_page,
    canEdit: can(ctx, PERMS[kind].edit) && (!owner.propertyId || ctx.propertyScope.all || ctx.propertyScope.ids.includes(owner.propertyId)),
    shareable: kind === "tenant" || kind === "lease",
  };
}

/** A file staff may open: it must belong to a live document they can see. */
export async function fileForStaff(ctx: StaffContext, fileId: string) {
  const doc = await scopedDb(ctx).document.findFirst({
    where: { fileId, deletedAt: null },
    select: { tenantId: true, leaseId: true, ticketId: true, expenseId: true, paymentId: true, file: { select: { storageKey: true, mimeType: true, originalName: true } } },
  });
  if (!doc || !can(ctx, PERMS[ownerKindOf(doc)].view)) {
    // Agreement files (D-072) are opened from Admin → Agreements or from a stay's agreement.
    const f = await agreementFileForStaff(ctx, fileId);
    if (f) return f;
    throw new NotFoundError();
  }
  const bytes = await storage().get(doc.file.storageKey);
  if (!bytes) throw new NotFoundError();
  return { bytes, mimeType: doc.file.mimeType, name: doc.file.originalName };
}
