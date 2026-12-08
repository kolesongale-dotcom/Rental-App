import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { authorize, canProperty } from "@/lib/permissions/authorize";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import { db } from "@/lib/db";
import { addDays, fromDb, isISODate, toDb, type ISODate } from "@/lib/dates";
import { parseDollars } from "@/lib/money";
import type { InvoiceStatus, Prisma } from "@/generated/prisma/client";
import { companyToday, nextNumber } from "../company";
import { ValidationError } from "../errors";
import { paginate, tableParams } from "../table";
import { displayStatus, refreshInvoice, type DisplayStatus } from "./invoice-engine";
import { fullName } from "./tenants";
import { paymentLink } from "./leases";

/**
 * Invoices (adapted from OpenKOS invoices + AdjustInvoice / VoidInvoice, Apache-2.0).
 * Money rows are append-only: lines and adjustments are never edited or
 * deleted (database triggers enforce it). A change is a new adjustment row;
 * a mistake is undone with a void (only before any payment) or a credit.
 */

export const invoiceListParams = tableParams(["number", "due_date", "period", "total", "balance", "status"] as const, "due_date");

const listInclude = {
  lease: {
    select: {
      id: true,
      reference: true,
      unit: { select: { id: true, name: true } },
      tenants: { where: { isPrimary: true }, include: { tenant: { select: { id: true, firstName: true, lastName: true } } } },
    },
  },
  property: { select: { id: true, name: true } },
} satisfies Prisma.InvoiceInclude;

type InvoiceWithList = Prisma.InvoiceGetPayload<{ include: typeof listInclude }>;

function toInvoiceRow(i: InvoiceWithList, today: ISODate) {
  const primary = i.lease.tenants[0]?.tenant;
  return {
    id: i.id,
    number: i.number,
    kind: i.kind,
    status: i.status,
    displayStatus: displayStatus(i, today),
    periodStart: fromDb(i.periodStart),
    periodEnd: fromDb(i.periodEnd),
    issueDate: fromDb(i.issueDate)!,
    dueDate: fromDb(i.dueDate)!,
    totalCents: i.totalCents,
    paidCents: i.paidCents,
    balanceCents: i.status === "void" ? 0 : i.totalCents - i.paidCents,
    paymentLinkUrl: i.paymentLinkUrl,
    memo: i.memo,
    lease: { id: i.lease.id, reference: i.lease.reference },
    unit: i.lease.unit,
    property: i.property,
    tenant: primary ? { id: primary.id, name: fullName(primary) } : null,
  };
}

export type InvoiceRow = ReturnType<typeof toInvoiceRow>;

const csv = (v: string | undefined) => (v ? v.split(",").filter(Boolean) : []);
const DISPLAY_STATUSES: DisplayStatus[] = ["pending", "partial", "overdue", "paid", "upcoming", "void"];

/**
 * Invoice list: company-wide collection queue (/lt/invoices) or one lease's
 * invoices (lease workspace → Invoices tab). Display statuses (Overdue,
 * Upcoming) are derived from dates, so they are filtered in SQL by date.
 */
export async function invoiceTable(ctx: StaffContext, raw: Record<string, string>, scope: { leaseId?: string } = {}) {
  authorize(ctx, "invoices.view");
  const p = invoiceListParams.parse(raw);
  const today = await companyToday(ctx.companyId);
  const t = toDb(today);
  const statuses = csv(raw.status).filter((s): s is DisplayStatus => (DISPLAY_STATUSES as string[]).includes(s));
  const propertyIds = csv(raw.properties).filter((id) => canProperty(ctx, id));
  const open: InvoiceStatus[] = ["pending", "partial"];
  const statusWhere: Record<DisplayStatus, Prisma.InvoiceWhereInput> = {
    overdue: { status: { in: open }, dueDate: { lt: t } },
    upcoming: { status: "pending", dueDate: { gte: t }, OR: [{ periodStart: { gt: t } }, { periodStart: null, issueDate: { gt: t } }] },
    pending: { status: "pending", dueDate: { gte: t }, OR: [{ periodStart: { lte: t } }, { periodStart: null, issueDate: { lte: t } }] },
    partial: { status: "partial", dueDate: { gte: t } },
    paid: { status: "paid" },
    void: { status: "void" },
  };
  const and: Prisma.InvoiceWhereInput[] = [];
  if (scope.leaseId) and.push({ leaseId: scope.leaseId });
  if (propertyIds.length) and.push({ propertyId: { in: propertyIds } });
  if (statuses.length) and.push({ OR: statuses.map((s) => statusWhere[s]) });
  if (p.search) {
    and.push({
      OR: [
        { number: { contains: p.search, mode: "insensitive" } },
        { lease: { reference: { contains: p.search, mode: "insensitive" } } },
        { lease: { unit: { name: { contains: p.search, mode: "insensitive" } } } },
        {
          lease: {
            tenants: {
              some: {
                tenant: { OR: [{ firstName: { contains: p.search, mode: "insensitive" } }, { lastName: { contains: p.search, mode: "insensitive" } }] },
              },
            },
          },
        },
      ],
    });
  }
  const where: Prisma.InvoiceWhereInput = { AND: and };
  const dir = p.sort.desc ? "desc" : "asc";
  const orderBy: Prisma.InvoiceOrderByWithRelationInput[] = {
    number: [{ number: dir }],
    due_date: [{ dueDate: dir }, { number: dir }],
    period: [{ periodStart: { sort: dir, nulls: "last" } }, { dueDate: dir }],
    total: [{ totalCents: dir }],
    balance: [{ totalCents: dir }],
    status: [{ status: dir }, { dueDate: "asc" }],
  }[p.sort.col] as Prisma.InvoiceOrderByWithRelationInput[];
  const sdb = scopedDb(ctx);
  const [total, rows, sums] = await Promise.all([
    sdb.invoice.count({ where }),
    sdb.invoice.findMany({ where, orderBy, skip: (p.page - 1) * p.per_page, take: p.per_page, include: listInclude }),
    Promise.all([
      // Due now: due today or earlier. Rent is billed up to two months ahead (D-039), so open invoices not yet due are counted apart.
      sdb.invoice.aggregate({ where: { AND: [...and.slice(0, scope.leaseId ? 1 : 0), { status: { in: open }, dueDate: { lte: t } }] }, _sum: { totalCents: true, paidCents: true }, _count: true }),
      sdb.invoice.aggregate({
        where: { AND: [...and.slice(0, scope.leaseId ? 1 : 0), { status: { in: open }, dueDate: { lt: t } }] },
        _sum: { totalCents: true, paidCents: true },
        _count: true,
      }),
      sdb.invoice.aggregate({
        where: { AND: [...and.slice(0, scope.leaseId ? 1 : 0), { status: { in: open }, dueDate: { gte: t, lte: toDb(addDays(today, 7)) } }] },
        _sum: { totalCents: true, paidCents: true },
        _count: true,
      }),
      sdb.invoice.aggregate({ where: { AND: [...and.slice(0, scope.leaseId ? 1 : 0), { status: { in: open }, dueDate: { gt: t } }] }, _sum: { totalCents: true, paidCents: true }, _count: true }),
    ]),
  ]);
  const bal = (a: (typeof sums)[number]) => (a._sum.totalCents ?? 0) - (a._sum.paidCents ?? 0);
  const stats = {
    dueNowCents: bal(sums[0]),
    dueNowCount: sums[0]._count,
    billedAheadCents: bal(sums[3]),
    billedAheadCount: sums[3]._count,
    overdueCents: bal(sums[1]),
    overdueCount: sums[1]._count,
    dueSoonCents: bal(sums[2]),
    dueSoonCount: sums[2]._count,
  };
  let data = rows.map((r) => toInvoiceRow(r, today));
  if (p.sort.col === "balance") data = data.sort((a, b) => (a.balanceCents - b.balanceCents) * (p.sort.desc ? -1 : 1));
  return { ...paginate(data, total, p.page, p.per_page), sort: p.sort.raw, search: p.search, perPage: p.per_page, stats };
}

/** Invoice detail page. */
export async function getInvoice(ctx: StaffContext, id: string) {
  authorize(ctx, "invoices.view");
  const today = await companyToday(ctx.companyId);
  const i = await scopedDb(ctx).invoice.findFirst({
    where: { id },
    include: {
      ...listInclude,
      lines: { orderBy: [{ position: "asc" }, { createdAt: "asc" }] },
      adjustments: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!i) throw new NotFoundError();
  // Staff names for the history (only members of this company).
  const userIds = [...new Set([i.voidedById, ...i.adjustments.map((a) => a.createdById)].filter((x): x is string => !!x))];
  const users = userIds.length
    ? await db.user.findMany({ where: { id: { in: userIds }, memberships: { some: { companyId: ctx.companyId } } }, select: { id: true, name: true } })
    : [];
  const nameOf = (id: string | null) => users.find((u) => u.id === id)?.name ?? null;
  return {
    ...toInvoiceRow(i, today),
    voidedAt: i.voidedAt?.toISOString() ?? null,
    voidReason: i.voidReason,
    voidedBy: nameOf(i.voidedById),
    lines: i.lines.map((l) => ({ id: l.id, kind: l.kind, description: l.description, amountCents: l.amountCents })),
    adjustments: i.adjustments.map((a) => ({
      id: a.id,
      amountCents: a.amountCents,
      reason: a.reason,
      createdAt: a.createdAt.toISOString(),
      createdBy: nameOf(a.createdById),
    })),
  };
}

export type InvoiceDetail = Awaited<ReturnType<typeof getInvoice>>;

// ───────────────────────── Adjust ─────────────────────────

export const adjustInput = z.object({
  type: z.enum(["charge", "credit"]),
  amount: z.string().transform((v, c) => {
    const cents = parseDollars(v);
    if (cents === null || cents <= 0) {
      c.addIssue({ code: "custom", message: "Enter an amount greater than $0." });
      return z.NEVER;
    }
    return cents;
  }),
  reason: z.string().trim().min(1, "Enter a reason.").max(200),
});

/** Add a charge (e.g. late fee) or a credit (e.g. discount) to an invoice. Append-only. */
export async function adjustInvoice(ctx: StaffContext, id: string, input: z.input<typeof adjustInput>, ip?: string) {
  const d = adjustInput.parse(input);
  const sdb = scopedDb(ctx);
  const inv = await sdb.invoice.findFirst({ where: { id }, select: { propertyId: true, status: true, totalCents: true, paidCents: true } });
  if (!inv) throw new NotFoundError();
  authorize(ctx, "invoices.adjust", { propertyId: inv.propertyId });
  if (inv.status === "void") throw new ValidationError("A void invoice cannot be adjusted.");
  const amountCents = d.type === "credit" ? -d.amount : d.amount;
  if (inv.totalCents + amountCents < inv.paidCents) {
    throw new ValidationError("This credit would make the total less than what has already been paid.", "amount");
  }
  if (inv.totalCents + amountCents < 0) throw new ValidationError("The total cannot go below $0.", "amount");
  await sdb.$transaction(async (tx) => {
    await tx.invoice.update({
      where: { id },
      data: { totalCents: { increment: amountCents }, adjustments: { create: { amountCents, reason: d.reason, createdById: ctx.userId } } },
    });
    await refreshInvoice(tx as unknown as Prisma.TransactionClient, id);
  });
  await audit({
    action: "invoices.adjust",
    actorId: ctx.userId,
    companyId: ctx.companyId,
    targetType: "invoice",
    targetId: id,
    propertyId: inv.propertyId,
    meta: { amountCents, reason: d.reason },
    ip,
  });
}

// ───────────────────────── Void ─────────────────────────

export const voidInput = z.object({ reason: z.string().trim().min(1, "Enter a reason.").max(200) });

/** Void an invoice that has no payments. Final: a void invoice is never reopened (DB guard). */
export async function voidInvoice(ctx: StaffContext, id: string, input: z.input<typeof voidInput>, ip?: string) {
  const d = voidInput.parse(input);
  const sdb = scopedDb(ctx);
  const inv = await sdb.invoice.findFirst({ where: { id }, select: { propertyId: true, status: true, paidCents: true } });
  if (!inv) throw new NotFoundError();
  authorize(ctx, "invoices.void", { propertyId: inv.propertyId });
  if (inv.status === "void") throw new ValidationError("This invoice is already void.");
  if (inv.paidCents > 0) throw new ValidationError("This invoice has payments. Reverse the payments first, or add a credit instead.");
  const { count } = await sdb.invoice.updateMany({
    where: { id, status: { not: "void" }, paidCents: 0 },
    data: { status: "void", voidedAt: new Date(), voidedById: ctx.userId, voidReason: d.reason },
  });
  if (count !== 1) throw new ValidationError("This invoice changed while you were working. Reload and try again.");
  await audit({ action: "invoices.void", actorId: ctx.userId, companyId: ctx.companyId, targetType: "invoice", targetId: id, propertyId: inv.propertyId, meta: { reason: d.reason }, ip });
}

// ───────────────────────── Manual (one-off) invoice ─────────────────────────

export const manualInvoiceInput = z.object({
  leaseId: z.string().min(1),
  dueDate: z.string().refine(isISODate, "Enter the due date."),
  lines: z
    .array(
      z.object({
        kind: z.enum(["late_fee", "fee", "other"]),
        description: z.string().trim().min(1, "Enter a description.").max(200),
        amount: z.string().transform((v, c) => {
          const cents = parseDollars(v);
          if (cents === null || cents <= 0) {
            c.addIssue({ code: "custom", message: "Enter an amount greater than $0." });
            return z.NEVER;
          }
          return cents;
        }),
      }),
    )
    .min(1, "Add at least one line.")
    .max(20),
  memo: z
    .string()
    .trim()
    .max(500)
    .optional()
    .transform((v) => v || null),
  paymentLinkUrl: paymentLink,
});

/** A one-off bill for a lease (e.g. repair charge, utility, late fee), outside the rent schedule. */
export async function createManualInvoice(ctx: StaffContext, input: z.input<typeof manualInvoiceInput>, ip?: string) {
  const d = manualInvoiceInput.parse(input);
  const sdb = scopedDb(ctx);
  const lease = await sdb.lease.findFirst({ where: { id: d.leaseId }, select: { id: true, propertyId: true, paymentLinkUrl: true } });
  if (!lease) throw new NotFoundError();
  authorize(ctx, "invoices.adjust", { propertyId: lease.propertyId });
  const today = await companyToday(ctx.companyId);
  if (d.dueDate < today) throw new ValidationError("The due date cannot be in the past.", "dueDate");
  const total = d.lines.reduce((n, l) => n + l.amount, 0);
  const inv = await sdb.$transaction(async (tx) => {
    const number = await nextNumber(tx as unknown as Prisma.TransactionClient, ctx.companyId, "invoice", Number(today.slice(0, 4)));
    return tx.invoice.create({
      data: {
        companyId: ctx.companyId,
        propertyId: lease.propertyId,
        leaseId: lease.id,
        number,
        kind: "manual",
        issueDate: toDb(today),
        dueDate: toDb(d.dueDate as ISODate),
        totalCents: total,
        status: "pending",
        memo: d.memo,
        paymentLinkUrl: d.paymentLinkUrl ?? lease.paymentLinkUrl,
        createdById: ctx.userId,
        lines: { create: d.lines.map((l, position) => ({ kind: l.kind, description: l.description, amountCents: l.amount, position })) },
      },
    });
  });
  await audit({
    action: "invoices.create",
    actorId: ctx.userId,
    companyId: ctx.companyId,
    targetType: "invoice",
    targetId: inv.id,
    propertyId: lease.propertyId,
    meta: { totalCents: total },
    ip,
  });
  return inv;
}
