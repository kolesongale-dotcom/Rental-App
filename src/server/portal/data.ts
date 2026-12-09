import "server-only";
import { z } from "zod";
import type { TenantContext } from "@/lib/auth/tenant-session";
import { db } from "@/lib/db";
import { fromDb, todayIn } from "@/lib/dates";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { PAYMENT_METHODS } from "@/lib/payments/allocate";
import { storage } from "@/lib/storage";
import type { Prisma } from "@/generated/prisma/client";
import { companyTimeZone } from "../company";
import { ValidationError } from "../errors";
import { readUpload, saveUpload, type Upload } from "../files";
import { recordPayment } from "../lt/payments";
import { createTicket } from "../lt/maintenance";
import { notifyStaff } from "../notify-staff";
import { formatCents } from "@/lib/money";
import { payUrlFor } from "../payment-page";

/**
 * Tenant portal data (adapted from OpenKOS tenant portal, Apache-2.0).
 * Every query is pinned to the signed-in tenant: leases they are on, and
 * only what hangs off those leases. Nothing here takes a staff context.
 */

const myLeases = (t: TenantContext): Prisma.LeaseWhereInput => ({ companyId: t.companyId, tenants: { some: { tenantId: t.tenantId } } });

const today = async (t: TenantContext) => todayIn(await companyTimeZone(t.companyId));

/**
 * Staff services are reused for the two things a tenant can do (report a
 * payment, request a repair) through a context that can only do those two
 * things in that one property, with no staff user behind it (D-060).
 */
function actingContext(t: TenantContext, propertyId: string, permissions: string[]): StaffContext {
  return {
    sessionId: t.sessionId,
    userId: "",
    name: t.name,
    email: t.email,
    companyId: t.companyId,
    membershipId: "",
    role: { id: "", key: "tenant", name: "Tenant", isSystem: true },
    permissions: new Set(permissions),
    propertyScope: { all: false, ids: [propertyId] },
  };
}

const invoiceState = (i: { status: string; dueDate: Date; totalCents: number; paidCents: number }, now: string) =>
  i.status === "pending" || i.status === "partial" ? (fromDb(i.dueDate) < now ? "overdue" : i.status === "partial" ? "partial" : "due") : i.status;

// ───────────────────────── Home ─────────────────────────

export async function portalHome(t: TenantContext) {
  const now = await today(t);
  const [leases, open, pending, tickets, documents] = await Promise.all([
    db.lease.findMany({
      where: { ...myLeases(t), status: "active" },
      orderBy: { startDate: "desc" },
      select: { id: true, reference: true, rentCents: true, dueDay: true, endDate: true, paymentLinkUrl: true, unit: { select: { name: true } }, property: { select: { name: true } } },
    }),
    db.invoice.findMany({
      where: { lease: myLeases(t), status: { in: ["pending", "partial"] } },
      orderBy: { dueDate: "asc" },
      select: { id: true, number: true, dueDate: true, totalCents: true, paidCents: true, status: true, paymentLinkUrl: true },
    }),
    db.payment.aggregate({ where: { lease: myLeases(t), status: "pending" }, _sum: { amountCents: true }, _count: true }),
    db.maintenanceTicket.findMany({
      where: { deletedAt: null, OR: [{ lease: myLeases(t) }, { reportedByTenantId: t.tenantId }], status: { in: ["reported", "in_progress"] } },
      orderBy: { createdAt: "desc" },
      take: 3,
      select: { id: true, reference: true, title: true, status: true, createdAt: true },
    }),
    db.document.count({ where: portalDocumentWhere(t) }),
  ]);
  const balanceCents = open.reduce((a, i) => a + i.totalCents - i.paidCents, 0);
  const next = open[0];
  return {
    today: now,
    leases: leases.map((l) => ({ ...l, endDate: fromDb(l.endDate), unit: l.unit.name, property: l.property.name })),
    balanceCents,
    dueNowCents: open.filter((i) => fromDb(i.dueDate) <= now).reduce((a, i) => a + i.totalCents - i.paidCents, 0),
    overdueCents: open.filter((i) => fromDb(i.dueDate) < now).reduce((a, i) => a + i.totalCents - i.paidCents, 0),
    openInvoices: open.length,
    nextInvoice: next ? { id: next.id, number: next.number, dueDate: fromDb(next.dueDate), balanceCents: next.totalCents - next.paidCents, overdue: fromDb(next.dueDate) < now } : null,
    // D-086: the lease's own link if it has one, else the shared Payment page.
    payLink: await payUrlFor(t.companyId, next?.paymentLinkUrl ?? leases.find((l) => l.paymentLinkUrl)?.paymentLinkUrl, next ? { ref: next.number, amountCents: next.totalCents - next.paidCents } : {}),
    pending: { count: pending._count, cents: pending._sum.amountCents ?? 0 },
    tickets: tickets.map((x) => ({ ...x, createdAt: x.createdAt.toISOString() })),
    documents,
  };
}

// ───────────────────────── Billing ─────────────────────────

export async function portalInvoices(t: TenantContext) {
  const now = await today(t);
  const rows = await db.invoice.findMany({
    where: { lease: myLeases(t), status: { not: "void" }, dueDate: { lte: new Date(Date.parse(`${now}T00:00:00Z`) + 45 * 86_400_000) } },
    orderBy: [{ dueDate: "desc" }, { number: "desc" }],
    take: 120,
    select: { id: true, number: true, kind: true, periodStart: true, periodEnd: true, dueDate: true, totalCents: true, paidCents: true, status: true, lease: { select: { unit: { select: { name: true } } } } },
  });
  return rows.map((i) => ({
    id: i.id,
    number: i.number,
    kind: i.kind,
    periodStart: fromDb(i.periodStart),
    periodEnd: fromDb(i.periodEnd),
    dueDate: fromDb(i.dueDate),
    totalCents: i.totalCents,
    balanceCents: i.totalCents - i.paidCents,
    state: invoiceState(i, now),
    unit: i.lease.unit.name,
  }));
}

export type PortalInvoice = Awaited<ReturnType<typeof portalInvoices>>[number];

export async function portalInvoice(t: TenantContext, id: string) {
  const now = await today(t);
  const i = await db.invoice.findFirst({
    where: { id, lease: myLeases(t), status: { not: "void" } },
    include: {
      lines: { orderBy: { position: "asc" }, select: { id: true, description: true, amountCents: true } },
      adjustments: { orderBy: { createdAt: "asc" }, select: { id: true, reason: true, amountCents: true } },
      allocations: { where: { payment: { status: { in: ["confirmed", "pending"] } } }, select: { amountCents: true, payment: { select: { id: true, number: true, receivedOn: true, status: true, method: true } } } },
      lease: { select: { id: true, reference: true, paymentLinkUrl: true, unit: { select: { name: true } }, property: { select: { name: true } } } },
    },
  });
  if (!i) throw new NotFoundError();
  return {
    id: i.id,
    number: i.number,
    periodStart: fromDb(i.periodStart),
    periodEnd: fromDb(i.periodEnd),
    dueDate: fromDb(i.dueDate),
    totalCents: i.totalCents,
    paidCents: i.paidCents,
    balanceCents: i.totalCents - i.paidCents,
    state: invoiceState(i, now),
    lines: i.lines,
    adjustments: i.adjustments,
    payments: i.allocations.map((a) => ({ ...a.payment, receivedOn: fromDb(a.payment.receivedOn), amountCents: a.amountCents })),
    leaseId: i.lease.id,
    unit: i.lease.unit.name,
    property: i.lease.property.name,
    payLink: await payUrlFor(t.companyId, i.paymentLinkUrl ?? i.lease.paymentLinkUrl, { ref: i.number, amountCents: i.totalCents - i.paidCents }),
  };
}

export async function portalPayments(t: TenantContext) {
  const rows = await db.payment.findMany({
    where: { lease: myLeases(t), status: { not: "void" } },
    orderBy: [{ receivedOn: "desc" }, { number: "desc" }],
    take: 120,
    select: {
      id: true,
      number: true,
      receivedOn: true,
      amountCents: true,
      method: true,
      status: true,
      rejectReason: true,
      source: true,
      allocations: { select: { invoice: { select: { number: true } } } },
    },
  });
  return rows.map((p) => ({ ...p, receivedOn: fromDb(p.receivedOn), invoices: p.allocations.map((a) => a.invoice.number) }));
}

export type PortalPayment = Awaited<ReturnType<typeof portalPayments>>[number];

/** Leases with open invoices the tenant can report a payment against. */
export async function payableLeases(t: TenantContext) {
  const leases = await db.lease.findMany({
    where: { ...myLeases(t), invoices: { some: { status: { in: ["pending", "partial"] } } } },
    select: {
      id: true,
      reference: true,
      unit: { select: { name: true } },
      invoices: { where: { status: { in: ["pending", "partial"] } }, orderBy: { dueDate: "asc" }, select: { id: true, number: true, dueDate: true, totalCents: true, paidCents: true } },
    },
  });
  return leases.map((l) => ({
    id: l.id,
    label: `${l.unit.name} · ${l.reference}`,
    invoices: l.invoices.map((i) => ({ id: i.id, number: i.number, dueDate: fromDb(i.dueDate), balanceCents: i.totalCents - i.paidCents })),
  }));
}

export const reportPaymentInput = z
  .object({
    leaseId: z.string().min(1, "Choose a lease.").max(40),
    invoiceId: z.string().max(40).optional(),
    amount: z.string().max(20),
    receivedOn: z.string().max(10),
    method: z.enum(PAYMENT_METHODS, { message: "Choose how you paid." }),
    checkNumber: z.string().max(30).optional(),
    reference: z.string().max(100).optional(),
    notes: z.string().max(1000).optional(),
  })
  .strict();

async function proofDocument(t: TenantContext, up: Upload, owner: { propertyId: string; paymentId?: string; ticketId?: string }, title: string, type: "receipt" | "photo") {
  const file = await saveUpload(db, t.companyId, up, { tenantId: t.tenantId });
  await db.document.create({
    data: { companyId: t.companyId, propertyId: owner.propertyId, paymentId: owner.paymentId ?? null, ticketId: owner.ticketId ?? null, fileId: file.id, type, title, sharedWithTenant: false },
  });
}

/** "I paid": waits as Awaiting review until staff confirm it. Proof (photo of the check, a receipt) is optional. */
export async function reportPayment(t: TenantContext, input: z.input<typeof reportPaymentInput>, proof: FormDataEntryValue | null, ip?: string) {
  const d = reportPaymentInput.parse(input);
  const lease = await db.lease.findFirst({ where: { id: d.leaseId, ...myLeases(t) }, select: { id: true, propertyId: true } });
  if (!lease) throw new NotFoundError();
  const up = proof && typeof proof !== "string" && proof.size > 0 ? await readUpload(proof, "proof") : null;
  const pending = await db.payment.count({ where: { leaseId: lease.id, status: "pending" } });
  if (pending >= 5) throw new ValidationError("You have several payments waiting for review. Please wait until they're checked.");
  const ctx = actingContext(t, lease.propertyId, ["payments.create"]);
  const { leaseId: _lease, ...payment } = d;
  void _lease;
  const p = await recordPayment(ctx, lease.id, { ...payment, tenantId: t.tenantId }, ip, { source: "tenant" });
  if (up) await proofDocument(t, up, { propertyId: lease.propertyId, paymentId: p.id }, `Proof for ${p.number}`, "receipt");
  const who = await db.tenant.findUnique({ where: { id: t.tenantId }, select: { firstName: true, lastName: true } });
  const paid = await db.payment.findUnique({ where: { id: p.id }, select: { amountCents: true } });
  await notifyStaff({
    companyId: t.companyId,
    propertyId: lease.propertyId,
    kind: "tenant_payment",
    subject: `Payment reported: ${formatCents(paid?.amountCents ?? 0)} from ${who?.firstName ?? "a tenant"} ${who?.lastName ?? ""}`.trim(),
    lines: [`${who ? `${who.firstName} ${who.lastName}` : "A tenant"} reported paying ${formatCents(paid?.amountCents ?? 0)} (${p.number})${up ? " and attached proof" : ""}. Check it arrived, then confirm or reject it.`],
    path: `/lt/payments/${p.id}`,
    action: "Review the payment",
  });
  return p;
}

// ───────────────────────── Lease ─────────────────────────

export async function portalLeases(t: TenantContext) {
  const rows = await db.lease.findMany({
    where: myLeases(t),
    orderBy: [{ status: "asc" }, { startDate: "desc" }],
    select: {
      id: true,
      reference: true,
      status: true,
      startDate: true,
      endDate: true,
      continuesMonthToMonth: true,
      rentCents: true,
      depositCents: true,
      dueDay: true,
      billingInterval: true,
      billingCount: true,
      unit: { select: { name: true } },
      property: { select: { name: true, address1: true, address2: true, city: true, state: true, zip: true } },
      tenants: { select: { isPrimary: true, tenant: { select: { firstName: true, lastName: true } } } },
    },
  });
  return rows.map((l) => ({
    ...l,
    startDate: fromDb(l.startDate),
    endDate: fromDb(l.endDate),
    tenants: l.tenants.map((x) => ({ name: `${x.tenant.firstName} ${x.tenant.lastName}`, isPrimary: x.isPrimary })),
  }));
}

// ───────────────────────── Maintenance ─────────────────────────

const ticketWhere = (t: TenantContext): Prisma.MaintenanceTicketWhereInput => ({ deletedAt: null, companyId: t.companyId, OR: [{ lease: myLeases(t) }, { reportedByTenantId: t.tenantId }] });

export async function portalTickets(t: TenantContext) {
  const rows = await db.maintenanceTicket.findMany({
    where: ticketWhere(t),
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, reference: true, title: true, status: true, priority: true, createdAt: true, resolvedAt: true, unit: { select: { name: true } } },
  });
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), resolvedAt: r.resolvedAt?.toISOString() ?? null, unit: r.unit?.name ?? null }));
}

export type PortalTicket = Awaited<ReturnType<typeof portalTickets>>[number];

/** One request. Staff-only details (cost, assignee, internal notes) are left out. */
export async function portalTicket(t: TenantContext, id: string) {
  const r = await db.maintenanceTicket.findFirst({
    where: { id, ...ticketWhere(t) },
    select: {
      id: true,
      reference: true,
      title: true,
      description: true,
      status: true,
      priority: true,
      createdAt: true,
      startedAt: true,
      resolvedAt: true,
      cancelledAt: true,
      resolutionNotes: true,
      reportedByTenantId: true,
      unit: { select: { name: true } },
      property: { select: { name: true } },
      documents: { where: { deletedAt: null, file: { uploadedByTenantId: t.tenantId } }, select: { id: true, title: true, fileId: true } },
    },
  });
  if (!r) throw new NotFoundError();
  return {
    ...r,
    createdAt: r.createdAt.toISOString(),
    startedAt: r.startedAt?.toISOString() ?? null,
    resolvedAt: r.resolvedAt?.toISOString() ?? null,
    cancelledAt: r.cancelledAt?.toISOString() ?? null,
    unit: r.unit?.name ?? null,
    property: r.property.name,
    reportedByMe: r.reportedByTenantId === t.tenantId,
  };
}

export const requestInput = z
  .object({
    leaseId: z.string().min(1).max(40),
    title: z.string().max(120),
    description: z.string().max(4000).optional(),
    urgent: z.enum(["true", "false"]).optional(),
  })
  .strict();

/** A repair request goes in as Reported for the unit on the tenant's active lease. Photos are optional. */
export async function openRequest(t: TenantContext, input: z.input<typeof requestInput>, photos: FormDataEntryValue[], ip?: string) {
  const d = requestInput.parse(input);
  const lease = await db.lease.findFirst({ where: { id: d.leaseId, ...myLeases(t), status: "active" }, select: { id: true, propertyId: true, unitId: true } });
  if (!lease) throw new NotFoundError();
  const files = photos.filter((f): f is File => typeof f !== "string" && f.size > 0);
  if (files.length > 5) throw new ValidationError("Attach up to 5 photos or files.", "photos");
  const ups = [];
  for (const f of files) ups.push(await readUpload(f, "photos"));
  const open = await db.maintenanceTicket.count({ where: { reportedByTenantId: t.tenantId, status: "reported", deletedAt: null } });
  if (open >= 10) throw new ValidationError("You have many open requests. Please wait for them to be looked at.");
  const ctx = actingContext(t, lease.propertyId, ["maintenance.create"]);
  const ticket = await createTicket(
    ctx,
    { propertyId: lease.propertyId, unitId: lease.unitId, title: d.title, description: d.description, priority: d.urgent === "true" ? "urgent" : "medium", blocksUnit: false },
    ip,
    { tenantId: t.tenantId },
  );
  for (const up of ups) await proofDocument(t, up, { propertyId: lease.propertyId, ticketId: ticket.id }, up.name, "photo");
  const who = await db.tenant.findUnique({ where: { id: t.tenantId }, select: { firstName: true, lastName: true } });
  await notifyStaff({
    companyId: t.companyId,
    propertyId: lease.propertyId,
    kind: d.urgent === "true" ? "urgent_repair" : "repair_request",
    subject: `${d.urgent === "true" ? "Urgent repair request" : "Repair request"}: ${d.title}`,
    lines: [`${who ? `${who.firstName} ${who.lastName}` : "A tenant"} sent a repair request${ups.length ? ` with ${ups.length} ${ups.length === 1 ? "photo" : "photos"}` : ""}:`, d.title, ...(d.description ? [d.description.length > 500 ? `${d.description.slice(0, 500)}…` : d.description] : [])],
    path: `/lt/maintenance/${ticket.id}`,
    action: "Open the request",
  });
  return ticket;
}

// ───────────────────────── Documents ─────────────────────────

/** Shared tenant and lease documents, plus files the tenant sent us themselves. */
function portalDocumentWhere(t: TenantContext): Prisma.DocumentWhereInput {
  return {
    companyId: t.companyId,
    deletedAt: null,
    OR: [
      { sharedWithTenant: true, OR: [{ tenantId: t.tenantId }, { lease: myLeases(t) }] },
      { file: { uploadedByTenantId: t.tenantId } },
    ],
  };
}

export async function portalDocuments(t: TenantContext) {
  const rows = await db.document.findMany({
    where: portalDocumentWhere(t),
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { id: true, title: true, type: true, createdAt: true, fileId: true, file: { select: { sizeBytes: true, originalName: true, uploadedByTenantId: true } } },
  });
  return rows.map((d) => ({
    id: d.id,
    title: d.title,
    type: d.type,
    createdAt: d.createdAt.toISOString(),
    fileId: d.fileId,
    sizeBytes: d.file.sizeBytes,
    fileName: d.file.originalName,
    fromMe: d.file.uploadedByTenantId === t.tenantId,
  }));
}

export async function portalFile(t: TenantContext, fileId: string) {
  const doc = await db.document.findFirst({ where: { ...portalDocumentWhere(t), fileId }, select: { file: { select: { storageKey: true, mimeType: true, originalName: true } } } });
  if (!doc) throw new NotFoundError();
  const bytes = await storage().get(doc.file.storageKey);
  if (!bytes) throw new NotFoundError();
  return { bytes, mimeType: doc.file.mimeType, name: doc.file.originalName };
}
