import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { authorize, canProperty } from "@/lib/permissions/authorize";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import { db } from "@/lib/db";
import { formatISODate, fromDb, isISODate, startOfMonth, toDb } from "@/lib/dates";
import { formatCents, parseDollars } from "@/lib/money";
import { leaseTenantIds, notifyTenants } from "../notify-staff";
import { allocatePayment, PAYMENT_METHODS, type OpenInvoice } from "@/lib/payments/allocate";
import type { PaymentStatus, Prisma } from "@/generated/prisma/client";
import { companyToday, nextNumber } from "../company";
import { ValidationError } from "../errors";
import { paginate, tableParams } from "../table";
import { refreshInvoice } from "./invoice-engine";
import { fullName } from "./tenants";

/**
 * Payments (adapted from OpenKOS RecordPayment / VerifyPayment / AllocatePayment, Apache-2.0).
 * A payment belongs to a lease and is split across its open invoices by
 * allocations (the chosen invoice first, then oldest due first). Staff-recorded
 * payments count at once; tenant-reported ones (portal, slice 3) wait as
 * Pending until staff confirm or reject them. Nothing is edited: a mistake or a
 * bounced check is a Void, and the right payment is recorded again.
 */

type Tx = Prisma.TransactionClient;
const plain = (tx: unknown) => tx as Tx;

// ───────────────────────── Open invoices of a lease ─────────────────────────

async function openInvoices(tx: Tx, leaseId: string): Promise<OpenInvoice[]> {
  // Lock the lease's open invoices so two payments can't both fill the same balance.
  await tx.$queryRaw`SELECT "id" FROM "Invoice" WHERE "leaseId" = ${leaseId} AND "status" IN ('pending', 'partial') ORDER BY "id" FOR UPDATE`;
  const rows = await tx.invoice.findMany({
    where: { leaseId, status: { in: ["pending", "partial"] } },
    select: { id: true, number: true, dueDate: true, totalCents: true, paidCents: true },
  });
  return rows.map((r) => ({ id: r.id, number: r.number, dueDate: fromDb(r.dueDate), balanceCents: r.totalCents - r.paidCents }));
}

async function applyConfirmed(tx: Tx, allocations: { invoiceId: string; amountCents: number }[], sign: 1 | -1) {
  for (const a of allocations) {
    await tx.invoice.update({ where: { id: a.invoiceId }, data: { paidCents: { increment: sign * a.amountCents } } });
    await refreshInvoice(tx, a.invoiceId);
  }
}

/** What the Record Payment sheet needs for one lease. */
export async function paymentDeps(ctx: StaffContext, leaseId: string) {
  authorize(ctx, "payments.view");
  const sdb = scopedDb(ctx);
  const lease = await sdb.lease.findFirst({
    where: { id: leaseId },
    select: {
      id: true,
      reference: true,
      propertyId: true,
      tenants: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], select: { isPrimary: true, tenant: { select: { id: true, firstName: true, lastName: true } } } },
    },
  });
  if (!lease) throw new NotFoundError();
  const open = await sdb.invoice.findMany({
    where: { leaseId, status: { in: ["pending", "partial"] } },
    orderBy: [{ dueDate: "asc" }, { number: "asc" }],
    select: { id: true, number: true, dueDate: true, periodStart: true, totalCents: true, paidCents: true },
  });
  return {
    leaseId: lease.id,
    leaseReference: lease.reference,
    today: await companyToday(ctx.companyId),
    canRecord: canProperty(ctx, lease.propertyId) && ctx.permissions.has("payments.create"),
    payers: lease.tenants.map((t) => ({ id: t.tenant.id, name: fullName(t.tenant), isPrimary: t.isPrimary })),
    openInvoices: open.map((i) => ({
      id: i.id,
      number: i.number,
      dueDate: fromDb(i.dueDate),
      periodStart: fromDb(i.periodStart),
      balanceCents: i.totalCents - i.paidCents,
    })),
  };
}

export type PaymentDeps = Awaited<ReturnType<typeof paymentDeps>>;

// ───────────────────────── Record ─────────────────────────

const dollars = (msg: string) =>
  z.string().transform((v, c) => {
    const cents = parseDollars(v);
    if (cents === null || cents <= 0) {
      c.addIssue({ code: "custom", message: msg });
      return z.NEVER;
    }
    return cents;
  });

export const paymentInput = z
  .object({
    amount: dollars("Enter an amount greater than $0."),
    receivedOn: z.string().refine(isISODate, "Enter the date the payment was received."),
    method: z.enum(PAYMENT_METHODS, { message: "Choose how it was paid." }),
    checkNumber: z.string().trim().max(30).optional().transform((v) => v || null),
    reference: z.string().trim().max(100).optional().transform((v) => v || null),
    tenantId: z.string().max(40).optional().transform((v) => v || null),
    notes: z.string().trim().max(1000).optional().transform((v) => v || null),
    invoiceId: z.string().max(40).optional().transform((v) => v || null),
  })
  .strict();

/**
 * Record a payment received for a lease. Staff entries count at once;
 * `source: "tenant"` (portal) waits as Pending for review.
 */
export async function recordPayment(
  ctx: StaffContext,
  leaseId: string,
  input: z.input<typeof paymentInput>,
  ip?: string,
  opts: { source?: "staff" | "tenant" } = {},
) {
  const d = paymentInput.parse(input);
  const source = opts.source ?? "staff";
  const sdb = scopedDb(ctx);
  const lease = await sdb.lease.findFirst({ where: { id: leaseId }, select: { id: true, propertyId: true, tenants: { select: { tenantId: true, isPrimary: true } } } });
  if (!lease) throw new NotFoundError();
  authorize(ctx, "payments.create", { propertyId: lease.propertyId });
  const today = await companyToday(ctx.companyId);
  if (d.receivedOn > today) throw new ValidationError("The payment date can't be in the future.", "receivedOn");
  if (d.tenantId && !lease.tenants.some((t) => t.tenantId === d.tenantId)) throw new ValidationError("Choose a tenant on this lease.", "tenantId");
  const tenantId = d.tenantId ?? lease.tenants.find((t) => t.isPrimary)?.tenantId ?? null;
  const status: PaymentStatus = source === "staff" ? "confirmed" : "pending";

  const result = await sdb.$transaction(async (stx) => {
    const tx = plain(stx);
    const open = await openInvoices(tx, leaseId);
    if (d.invoiceId && !open.some((i) => i.id === d.invoiceId)) {
      throw new ValidationError("That invoice is already paid or void. Reload and try again.");
    }
    const owed = open.reduce((s, i) => s + i.balanceCents, 0);
    const allocations = allocatePayment(open, d.amount, d.invoiceId);
    if (!allocations) {
      throw new ValidationError(
        owed === 0
          ? "This lease has nothing left to pay. Add a one-off invoice first if the tenant owes something else."
          : `That's more than this lease owes (${(owed / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })}).`,
        "amount",
      );
    }
    const number = await nextNumber(tx, ctx.companyId, "receipt", Number(today.slice(0, 4)));
    const payment = await stx.payment.create({
      data: {
        companyId: ctx.companyId,
        propertyId: lease.propertyId,
        leaseId,
        tenantId,
        number,
        receivedOn: toDb(d.receivedOn),
        amountCents: d.amount,
        method: d.method,
        checkNumber: d.method === "check" ? d.checkNumber : null,
        reference: d.reference,
        notes: d.notes,
        source,
        status,
        recordedById: ctx.userId || null,
        confirmedById: status === "confirmed" ? ctx.userId : null,
        confirmedAt: status === "confirmed" ? new Date() : null,
        allocations: { create: allocations },
      },
      select: { id: true, number: true },
    });
    if (status === "confirmed") await applyConfirmed(tx, allocations, 1);
    return { ...payment, allocations };
  });
  await audit({
    action: "payments.record",
    actorId: ctx.userId || null,
    companyId: ctx.companyId,
    targetType: "payment",
    targetId: result.id,
    propertyId: lease.propertyId,
    meta: { number: result.number, amountCents: d.amount, method: d.method, status, allocations: result.allocations },
    ip,
  });
  // D-084: a payment staff record counts at once; the tenant hears it was received.
  if (status === "confirmed" && tenantId) {
    await notifyTenants({
      companyId: ctx.companyId,
      propertyId: lease.propertyId,
      tenantIds: [tenantId],
      kind: "payment_confirmed",
      subject: `Payment received: ${formatCents(d.amount)}`,
      lines: [`We received your payment of ${formatCents(d.amount)} on ${formatISODate(d.receivedOn)} (receipt ${result.number}). Thank you!`],
      path: "/portal/billing",
      action: "See your billing",
      dedupeKey: `payment_confirmed:${result.id}`,
    });
  }
  return { id: result.id, number: result.number };
}

// ───────────────────────── Review (tenant-reported) ─────────────────────────

export const verifyInput = z
  .object({
    decision: z.enum(["confirm", "reject"]),
    reason: z.string().trim().max(200).optional().transform((v) => v || null),
  })
  .strict()
  .refine((v) => v.decision === "confirm" || !!v.reason, { message: "Say why it is rejected (the tenant will see it).", path: ["reason"] });

/** Confirm a pending payment (it starts counting) or reject it (never received). */
export async function verifyPayment(ctx: StaffContext, id: string, input: z.input<typeof verifyInput>, ip?: string) {
  const d = verifyInput.parse(input);
  const sdb = scopedDb(ctx);
  const p = await sdb.payment.findFirst({ where: { id }, select: { propertyId: true, leaseId: true, number: true, tenantId: true, amountCents: true, receivedOn: true } });
  if (!p) throw new NotFoundError();
  authorize(ctx, "payments.verify", { propertyId: p.propertyId });
  await sdb.$transaction(async (stx) => {
    const tx = plain(stx);
    const open = await openInvoices(tx, p.leaseId);
    const [locked] = await tx.$queryRaw<{ status: PaymentStatus }[]>`SELECT "status" FROM "Payment" WHERE "id" = ${id} FOR UPDATE`;
    if (locked?.status !== "pending") throw new ValidationError("This payment has already been reviewed.");
    if (d.decision === "reject") {
      await tx.payment.update({ where: { id }, data: { status: "rejected", rejectReason: d.reason, confirmedById: ctx.userId, confirmedAt: new Date() } });
      return;
    }
    const allocations = await tx.paymentAllocation.findMany({ where: { paymentId: id }, select: { invoiceId: true, amountCents: true } });
    for (const a of allocations) {
      const inv = open.find((i) => i.id === a.invoiceId);
      if (!inv || inv.balanceCents < a.amountCents) {
        throw new ValidationError("Confirming this would overpay an invoice that was paid another way. Reject it, then record the right amount.");
      }
    }
    await tx.payment.update({ where: { id }, data: { status: "confirmed", confirmedById: ctx.userId, confirmedAt: new Date() } });
    await applyConfirmed(tx, allocations, 1);
  });
  await audit({
    action: d.decision === "confirm" ? "payments.confirm" : "payments.reject",
    actorId: ctx.userId,
    companyId: ctx.companyId,
    targetType: "payment",
    targetId: id,
    propertyId: p.propertyId,
    meta: { number: p.number, reason: d.reason },
    ip,
  });
  // D-084: tell the tenant how their report was reviewed.
  const amount = formatCents(p.amountCents);
  const on = formatISODate(fromDb(p.receivedOn));
  await notifyTenants({
    companyId: ctx.companyId,
    propertyId: p.propertyId,
    tenantIds: p.tenantId ? [p.tenantId] : await leaseTenantIds(p.leaseId),
    kind: d.decision === "confirm" ? "payment_confirmed" : "payment_questioned",
    subject: d.decision === "confirm" ? `Payment confirmed: ${amount}` : `We couldn't confirm your payment of ${amount}`,
    lines:
      d.decision === "confirm"
        ? [`Your payment of ${amount} from ${on} (${p.number}) is confirmed and counted toward your rent. Thank you!`]
        : [`We couldn't confirm the payment of ${amount} you reported for ${on} (${p.number}).`, `Reason: ${d.reason}`, "Please get in touch with us, or report it again with the right details."],
    path: "/portal/billing",
    action: "See your billing",
    dedupeKey: `payment_reviewed:${id}`,
  });
}

// ───────────────────────── Void ─────────────────────────

export const voidPaymentInput = z.object({ reason: z.string().trim().min(1, "Enter a reason.").max(200) }).strict();

/** Reverse a confirmed payment (bounced check, entered by mistake). Its invoices reopen. Final. */
export async function voidPayment(ctx: StaffContext, id: string, input: z.input<typeof voidPaymentInput>, ip?: string) {
  const d = voidPaymentInput.parse(input);
  const sdb = scopedDb(ctx);
  const p = await sdb.payment.findFirst({ where: { id }, select: { propertyId: true, leaseId: true, number: true, amountCents: true } });
  if (!p) throw new NotFoundError();
  authorize(ctx, "payments.void", { propertyId: p.propertyId });
  await sdb.$transaction(async (stx) => {
    const tx = plain(stx);
    const [locked] = await tx.$queryRaw<{ status: PaymentStatus }[]>`SELECT "status" FROM "Payment" WHERE "id" = ${id} FOR UPDATE`;
    if (locked?.status !== "confirmed") throw new ValidationError("Only a confirmed payment can be voided.");
    const allocations = await tx.paymentAllocation.findMany({ where: { paymentId: id }, select: { invoiceId: true, amountCents: true } });
    await tx.$queryRaw`SELECT "id" FROM "Invoice" WHERE "id" = ANY(${allocations.map((a) => a.invoiceId)}::text[]) ORDER BY "id" FOR UPDATE`;
    await tx.payment.update({ where: { id }, data: { status: "void", voidedAt: new Date(), voidedById: ctx.userId, voidReason: d.reason } });
    await applyConfirmed(tx, allocations, -1);
  });
  await audit({
    action: "payments.void",
    actorId: ctx.userId,
    companyId: ctx.companyId,
    targetType: "payment",
    targetId: id,
    propertyId: p.propertyId,
    meta: { number: p.number, amountCents: p.amountCents, reason: d.reason },
    ip,
  });
}

// ───────────────────────── Lists ─────────────────────────

export const paymentListParams = tableParams(["number", "received", "amount", "status", "method"] as const, "-received");

const listInclude = {
  lease: { select: { id: true, reference: true, unit: { select: { id: true, name: true } } } },
  property: { select: { id: true, name: true } },
  tenant: { select: { id: true, firstName: true, lastName: true } },
  allocations: { select: { amountCents: true, invoice: { select: { id: true, number: true } } } },
} satisfies Prisma.PaymentInclude;

type PaymentWithList = Prisma.PaymentGetPayload<{ include: typeof listInclude }>;

function toPaymentRow(p: PaymentWithList) {
  return {
    id: p.id,
    number: p.number,
    receivedOn: fromDb(p.receivedOn),
    amountCents: p.amountCents,
    method: p.method,
    checkNumber: p.checkNumber,
    reference: p.reference,
    status: p.status,
    source: p.source,
    lease: { id: p.lease.id, reference: p.lease.reference },
    unit: p.lease.unit,
    property: p.property,
    tenant: p.tenant ? { id: p.tenant.id, name: fullName(p.tenant) } : null,
    invoices: p.allocations.map((a) => ({ id: a.invoice.id, number: a.invoice.number, amountCents: a.amountCents })),
  };
}

export type PaymentRow = ReturnType<typeof toPaymentRow>;

const csv = (v: string | undefined) => (v ? v.split(",").filter(Boolean) : []);
const STATUSES: PaymentStatus[] = ["pending", "confirmed", "rejected", "void"];

/** Payments list: company-wide (/lt/payments), one lease, or one invoice. */
export async function paymentTable(ctx: StaffContext, raw: Record<string, string>, scope: { leaseId?: string; invoiceId?: string } = {}) {
  authorize(ctx, "payments.view");
  const p = paymentListParams.parse(raw);
  const today = await companyToday(ctx.companyId);
  const statuses = csv(raw.status).filter((s): s is PaymentStatus => (STATUSES as string[]).includes(s));
  const methods = csv(raw.method).filter((m): m is (typeof PAYMENT_METHODS)[number] => (PAYMENT_METHODS as readonly string[]).includes(m));
  const propertyIds = csv(raw.properties).filter((id) => canProperty(ctx, id));
  const from = isISODate(raw.from ?? "") ? raw.from : null;
  const to = isISODate(raw.to ?? "") ? raw.to : null;
  const base: Prisma.PaymentWhereInput[] = [];
  if (scope.leaseId) base.push({ leaseId: scope.leaseId });
  if (scope.invoiceId) base.push({ allocations: { some: { invoiceId: scope.invoiceId } } });
  const and = [...base];
  if (propertyIds.length) and.push({ propertyId: { in: propertyIds } });
  if (statuses.length) and.push({ status: { in: statuses } });
  if (methods.length) and.push({ method: { in: methods } });
  if (from) and.push({ receivedOn: { gte: toDb(from) } });
  if (to) and.push({ receivedOn: { lte: toDb(to) } });
  if (p.search) {
    const s = { contains: p.search, mode: "insensitive" as const };
    and.push({
      OR: [
        { number: s },
        { checkNumber: s },
        { reference: s },
        { lease: { reference: s } },
        { lease: { unit: { name: s } } },
        { tenant: { OR: [{ firstName: s }, { lastName: s }] } },
        { allocations: { some: { invoice: { number: s } } } },
      ],
    });
  }
  const where: Prisma.PaymentWhereInput = { AND: and };
  const dir = p.sort.desc ? "desc" : "asc";
  const orderBy = {
    number: [{ number: dir }],
    received: [{ receivedOn: dir }, { number: dir }],
    amount: [{ amountCents: dir }],
    status: [{ status: dir }, { receivedOn: "desc" }],
    method: [{ method: dir }, { receivedOn: "desc" }],
  }[p.sort.col] as Prisma.PaymentOrderByWithRelationInput[];
  const sdb = scopedDb(ctx);
  const monthStart = toDb(startOfMonth(today));
  const [total, rows, month, pending] = await Promise.all([
    sdb.payment.count({ where }),
    sdb.payment.findMany({ where, orderBy, skip: (p.page - 1) * p.per_page, take: p.per_page, include: listInclude }),
    sdb.payment.aggregate({ where: { AND: [...base, { status: "confirmed", receivedOn: { gte: monthStart } }] }, _sum: { amountCents: true }, _count: true }),
    sdb.payment.aggregate({ where: { AND: [...base, { status: "pending" }] }, _sum: { amountCents: true }, _count: true }),
  ]);
  const stats = {
    collectedThisMonthCents: month._sum.amountCents ?? 0,
    paymentsThisMonth: month._count,
    pendingCount: pending._count,
    pendingCents: pending._sum.amountCents ?? 0,
  };
  return { ...paginate(rows.map(toPaymentRow), total, p.page, p.per_page), sort: p.sort.raw, search: p.search, perPage: p.per_page, stats };
}

/** Payment detail and printable receipt. */
export async function getPayment(ctx: StaffContext, id: string) {
  authorize(ctx, "payments.view");
  const p = await scopedDb(ctx).payment.findFirst({
    where: { id },
    include: {
      ...listInclude,
      allocations: {
        orderBy: { createdAt: "asc" },
        select: {
          amountCents: true,
          invoice: { select: { id: true, number: true, periodStart: true, periodEnd: true, dueDate: true, totalCents: true, paidCents: true, status: true, kind: true } },
        },
      },
      property: { select: { id: true, name: true, address1: true, address2: true, city: true, state: true, zip: true } },
      documents: { where: { deletedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, title: true, fileId: true } },
    },
  });
  if (!p) throw new NotFoundError();
  const userIds = [...new Set([p.recordedById, p.confirmedById, p.voidedById].filter((x): x is string => !!x))];
  const users = userIds.length
    ? await db.user.findMany({ where: { id: { in: userIds }, memberships: { some: { companyId: ctx.companyId } } }, select: { id: true, name: true } })
    : [];
  const nameOf = (uid: string | null) => users.find((u) => u.id === uid)?.name ?? null;
  const company = await db.company.findUniqueOrThrow({
    where: { id: ctx.companyId },
    select: { name: true, legalName: true, email: true, phone: true, address1: true, address2: true, city: true, state: true, zip: true },
  });
  return {
    ...toPaymentRow({ ...p, allocations: p.allocations.map((a) => ({ amountCents: a.amountCents, invoice: { id: a.invoice.id, number: a.invoice.number } })) }),
    notes: p.notes,
    proof: p.documents,
    rejectReason: p.rejectReason,
    voidReason: p.voidReason,
    createdAt: p.createdAt.toISOString(),
    confirmedAt: p.confirmedAt?.toISOString() ?? null,
    voidedAt: p.voidedAt?.toISOString() ?? null,
    recordedBy: nameOf(p.recordedById),
    confirmedBy: nameOf(p.confirmedById),
    voidedBy: nameOf(p.voidedById),
    propertyAddress: p.property,
    company,
    lines: p.allocations.map((a) => ({
      invoiceId: a.invoice.id,
      number: a.invoice.number,
      kind: a.invoice.kind,
      periodStart: fromDb(a.invoice.periodStart),
      periodEnd: fromDb(a.invoice.periodEnd),
      dueDate: fromDb(a.invoice.dueDate),
      amountCents: a.amountCents,
      invoiceBalanceCents: a.invoice.status === "void" ? 0 : a.invoice.totalCents - a.invoice.paidCents,
    })),
  };
}

export type PaymentDetail = Awaited<ReturnType<typeof getPayment>>;

