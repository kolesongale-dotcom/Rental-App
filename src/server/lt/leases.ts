import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { authorize, canProperty } from "@/lib/permissions/authorize";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { scopedDb, type ScopedDb } from "@/lib/permissions/scoped";
import { addDays, addMonths, fromDb, isISODate, maxDate, toDb, type ISODate } from "@/lib/dates";
import { parseDollars } from "@/lib/money";
import { monthlyEquivalentCents } from "@/lib/leases/schedule";
import type { LeaseStatus, Prisma } from "@/generated/prisma/client";
import { companyToday, nextNumber } from "../company";
import { ValidationError } from "../errors";
import { paginate, tableParams } from "../table";
import { generateForLease } from "./invoice-engine";
import { fullName } from "./tenants";
import { attachLeaseAgreement } from "../agreements";
import { carryLateFee } from "./late-fees";
import { checkDualModeTerms, holdLeaseNights, holdsNights, moveLeaseNights, releaseLeaseNights, rethrowOverlap } from "./lease-calendar";

/**
 * Leases (adapted from OpenKOS CreateLease / RenewLease / MoveOutLease /
 * SettleLeaseDeposit, Apache-2.0). Rules kept from OpenKOS:
 *  - one active lease per unit (also a DB index); extra tenants join it as co-tenants;
 *  - a tenant can be on only one active lease;
 *  - a whole-property unit conflicts with every other lease in the property;
 *  - capacity limits the number of tenants;
 *  - units under maintenance or unavailable cannot be leased;
 *  - invoices are generated right after create/renew/transfer.
 */

type Tx = Parameters<Parameters<ScopedDb["$transaction"]>[0]>[0];
/** The scoped transaction client has the same runtime API as a plain one; its extension types just do not line up with Prisma.TransactionClient. */
const plain = (tx: Tx) => tx as unknown as Prisma.TransactionClient;

const MOVE_OUT_REASONS = ["end_of_contract", "voluntary_move", "policy_violation", "eviction", "other"] as const;
export const MOVE_OUT_REASON_OPTIONS: { value: (typeof MOVE_OUT_REASONS)[number]; label: string }[] = [
  { value: "end_of_contract", label: "End of Contract" },
  { value: "voluntary_move", label: "Voluntary Move" },
  { value: "policy_violation", label: "Policy Violation" },
  { value: "eviction", label: "Eviction" },
  { value: "other", label: "Other" },
];

// ───────────────────────── Input parsing ─────────────────────────

const dollars = (label: string, { allowZero = false } = {}) =>
  z.string().transform((v, c) => {
    const cents = parseDollars(v);
    if (cents === null || cents < 0 || (!allowZero && cents === 0)) {
      c.addIssue({ code: "custom", message: `Enter ${label}${allowZero ? "" : " greater than $0"}.` });
      return z.NEVER;
    }
    return cents;
  });

const date = (msg = "Enter a valid date.") =>
  z
    .string()
    .refine(isISODate, msg)
    .transform((v) => v as ISODate);

const optionalDate = z
  .string()
  .optional()
  .transform((v, c) => {
    if (!v) return null;
    if (!isISODate(v)) {
      c.addIssue({ code: "custom", message: "Enter a valid date." });
      return z.NEVER;
    }
    return v as ISODate;
  });

/** A pasted payment link (D-020): https only, shown to tenants as a Pay button. */
export const paymentLink = z
  .string()
  .trim()
  .max(500)
  .optional()
  .transform((v, c) => {
    if (!v) return null;
    let u: URL;
    try {
      u = new URL(v);
    } catch {
      c.addIssue({ code: "custom", message: "Paste the full link, starting with https://" });
      return z.NEVER;
    }
    if (u.protocol !== "https:") {
      c.addIssue({ code: "custom", message: "Payment links must start with https://" });
      return z.NEVER;
    }
    return u.toString();
  });

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : null));

export const leaseCreateInput = z
  .object({
    unitId: z.string().min(1, "Choose a unit."),
    tenantIds: z.array(z.string().min(1)).min(1, "Select at least one tenant.").max(20),
    startDate: date("Enter the move-in date."),
    // Required for a new lease (checked in createLease); adding a co-tenant to a lease sends none.
    endDate: optionalDate,
    continuesMonthToMonth: z.boolean().default(false),
    rent: dollars("the rent").optional(),
    billingInterval: z.enum(["month", "week", "year"]).default("month"),
    billingCount: z.coerce.number().int().min(1).max(12).default(1),
    billingStrategy: z.enum(["advance", "arrears"]).default("advance"),
    dueDay: z.coerce.number().int().min(1).max(31).default(1),
    prorate: z.boolean().default(true),
    deposit: dollars("the deposit", { allowZero: true }).optional(),
    depositReceivedOn: optionalDate,
    paymentLinkUrl: paymentLink,
    notes: optionalText(4000),
  })
  .refine((d) => !d.endDate || d.endDate >= d.startDate, { path: ["endDate"], message: "The end date must be after the start date." });

// ───────────────────────── Reads ─────────────────────────

export const leaseListParams = tableParams(["reference", "start_date", "end_date", "rent", "due_day", "status"] as const, "status");

export type RentStatus = "paid" | "partial" | "overdue" | "due" | "due_today" | "due_soon";

type OpenInvoice = { status: string; dueDate: Date; periodStart: Date | null; issueDate: Date; totalCents: number; paidCents: number };

/** OpenKOS "payment status" of a lease, from its open invoices. */
export function rentStatus(invoices: OpenInvoice[], today: ISODate): RentStatus {
  const open = invoices.filter((i) => i.status === "pending" || i.status === "partial");
  const soon = addDays(today, 7);
  if (open.some((i) => fromDb(i.dueDate) < today)) return "overdue";
  if (open.some((i) => fromDb(i.dueDate) === today)) return "due_today";
  const current = open.filter((i) => fromDb(i.periodStart ?? i.issueDate) <= today || fromDb(i.dueDate) <= soon);
  if (current.some((i) => i.status === "partial")) return "partial";
  if (current.some((i) => fromDb(i.dueDate) <= soon)) return "due_soon";
  if (current.length) return "due";
  return "paid";
}

const listInclude = {
  unit: { select: { id: true, name: true, isWholeProperty: true, kind: true } },
  property: { select: { id: true, name: true, city: true } },
  tenants: { include: { tenant: { select: { id: true, firstName: true, lastName: true, phone: true } } }, orderBy: { isPrimary: "desc" } },
  invoices: {
    where: { status: { in: ["pending", "partial"] } },
    select: { status: true, dueDate: true, periodStart: true, issueDate: true, totalCents: true, paidCents: true },
  },
} satisfies Prisma.LeaseInclude;

type LeaseWithList = Prisma.LeaseGetPayload<{ include: typeof listInclude }>;

/** The first unpaid amount not yet due: its due date and what is owed that day. */
function nextPayment(invoices: { dueDate: Date; totalCents: number; paidCents: number }[], today: ISODate) {
  const later = invoices.map((i) => ({ due: fromDb(i.dueDate), cents: i.totalCents - i.paidCents })).filter((i) => i.due > today && i.cents > 0);
  if (!later.length) return null;
  const due = later.reduce((m, i) => (i.due < m ? i.due : m), later[0].due);
  return { dueDate: due, cents: later.filter((i) => i.due === due).reduce((n, i) => n + i.cents, 0) };
}

function toLeaseRow(l: LeaseWithList, today: ISODate) {
  const overdue = l.invoices.filter((i) => fromDb(i.dueDate) < today);
  return {
    id: l.id,
    reference: l.reference,
    status: l.status,
    startDate: fromDb(l.startDate),
    endDate: fromDb(l.endDate),
    continuesMonthToMonth: l.continuesMonthToMonth,
    terminationDate: fromDb(l.terminationDate),
    rentCents: l.rentCents,
    billingInterval: l.billingInterval,
    billingCount: l.billingCount,
    billingStrategy: l.billingStrategy,
    dueDay: l.dueDay,
    prorate: l.prorate,
    depositCents: l.depositCents,
    depositReceivedOn: fromDb(l.depositReceivedOn),
    paymentLinkUrl: l.paymentLinkUrl,
    moveOutReason: l.moveOutReason,
    notes: l.notes,
    monthlyEquivalentCents: monthlyEquivalentCents(l.rentCents, l.billingInterval, l.billingCount),
    unit: l.unit,
    property: l.property,
    tenants: l.tenants.map((t) => ({ id: t.tenant.id, name: fullName(t.tenant), phone: t.tenant.phone, isPrimary: t.isPrimary })),
    rentStatus: l.status === "active" ? rentStatus(l.invoices, today) : null,
    // Rent is billed up to two months ahead (D-039): only what is due today or earlier counts as due now.
    dueNowCents: l.invoices.filter((i) => fromDb(i.dueDate) <= today).reduce((n, i) => n + i.totalCents - i.paidCents, 0),
    nextPayment: nextPayment(l.invoices, today),
    overdueCents: overdue.reduce((n, i) => n + i.totalCents - i.paidCents, 0),
  };
}

export type LeaseRow = ReturnType<typeof toLeaseRow>;

const csv = (v: string | undefined) => (v ? v.split(",").filter(Boolean) : []);
const STATUS_ORDER: Record<LeaseStatus, number> = { active: 0, expired: 1, renewed: 2, terminated: 3 };

/** Leases list (OpenKOS leases index), optionally limited to a property, unit or tenant workspace. */
export async function leaseTable(
  ctx: StaffContext,
  raw: Record<string, string>,
  scope: { propertyId?: string; unitId?: string; tenantId?: string } = {},
) {
  authorize(ctx, "leases.view", { propertyId: scope.propertyId });
  const p = leaseListParams.parse(raw);
  const today = await companyToday(ctx.companyId);
  const statuses = csv(raw.status).filter((s): s is LeaseStatus => ["active", "expired", "terminated", "renewed"].includes(s));
  const propertyIds = csv(raw.properties).filter((id) => canProperty(ctx, id));
  const payment = csv(raw.payment_status);
  const where: Prisma.LeaseWhereInput = {
    ...(scope.propertyId ? { propertyId: scope.propertyId } : propertyIds.length ? { propertyId: { in: propertyIds } } : {}),
    ...(scope.unitId ? { unitId: scope.unitId } : {}),
    ...(scope.tenantId ? { tenants: { some: { tenantId: scope.tenantId } } } : {}),
    ...(statuses.length ? { status: { in: statuses } } : {}),
    ...(p.search
      ? {
          OR: [
            { reference: { contains: p.search, mode: "insensitive" } },
            { unit: { name: { contains: p.search, mode: "insensitive" } } },
            { property: { name: { contains: p.search, mode: "insensitive" } } },
            {
              tenants: {
                some: {
                  tenant: {
                    OR: [{ firstName: { contains: p.search, mode: "insensitive" } }, { lastName: { contains: p.search, mode: "insensitive" } }],
                  },
                },
              },
            },
          ],
        }
      : {}),
  };
  const rows = (await scopedDb(ctx).lease.findMany({ where, include: listInclude })).map((l) => toLeaseRow(l, today));
  let data = payment.length ? rows.filter((r) => r.rentStatus && payment.includes(r.rentStatus)) : rows;
  const dir = p.sort.desc ? -1 : 1;
  const cmp: Record<string, (a: LeaseRow, b: LeaseRow) => number> = {
    reference: (a, b) => a.reference.localeCompare(b.reference),
    start_date: (a, b) => a.startDate.localeCompare(b.startDate),
    end_date: (a, b) => (a.endDate ?? "9999").localeCompare(b.endDate ?? "9999"),
    rent: (a, b) => a.monthlyEquivalentCents - b.monthlyEquivalentCents,
    due_day: (a, b) => a.dueDay - b.dueDay,
    status: (a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || b.startDate.localeCompare(a.startDate),
  };
  data = [...data].sort((a, b) => cmp[p.sort.col](a, b) * dir);
  const total = data.length;
  const active = rows.filter((r) => r.status === "active");
  const stats = {
    activeLeases: active.length,
    overdueCents: rows.reduce((n, r) => n + r.overdueCents, 0),
    // A lease that continues month-to-month doesn't lapse, so it isn't "expiring" (D-080).
    expiringSoon: active.filter((r) => r.endDate && !r.continuesMonthToMonth && r.endDate >= today && r.endDate <= addDays(today, 60)).length,
    rolling: active.filter((r) => r.continuesMonthToMonth).length,
    monthlyRentRollCents: active.reduce((n, r) => n + r.monthlyEquivalentCents, 0),
  };
  const page = data.slice((p.page - 1) * p.per_page, p.page * p.per_page);
  return { ...paginate(page, total, p.page, p.per_page), sort: p.sort.raw, search: p.search, perPage: p.per_page, stats };
}

/** Lease workspace / detail sheet. */
export async function getLease(ctx: StaffContext, id: string) {
  authorize(ctx, "leases.view");
  const today = await companyToday(ctx.companyId);
  const l = await scopedDb(ctx).lease.findFirst({
    where: { id },
    include: {
      ...listInclude,
      occupants: { orderBy: { createdAt: "asc" } },
      depositSettlement: { include: { deductions: true } },
      previousLease: { select: { id: true, reference: true } },
      nextLease: { select: { id: true, reference: true } },
    },
  });
  if (!l) throw new NotFoundError();
  const s = l.depositSettlement;
  return {
    ...toLeaseRow(l, today),
    occupants: l.occupants.map((o) => ({ id: o.id, name: o.name, relationship: o.relationship })),
    previousLease: l.previousLease,
    nextLease: l.nextLease,
    depositSettlement: s
      ? {
          status: s.status,
          heldCents: s.heldCents,
          refundCents: s.refundCents,
          deductionsCents: s.deductions.reduce((n, d) => n + d.amountCents, 0),
          settledOn: fromDb(s.settledOn),
          refundReference: s.refundReference,
          notes: s.notes,
          deductions: s.deductions.map((d) => ({ id: d.id, reason: d.reason, description: d.description, amountCents: d.amountCents })),
        }
      : null,
  };
}

export type LeaseDetail = Awaited<ReturnType<typeof getLease>>;

// ───────────────────────── Create / add co-tenants ─────────────────────────

async function lockUnit(tx: Tx, unitId: string) {
  await tx.$executeRaw`SELECT 1 FROM "Unit" WHERE "id" = ${unitId} FOR UPDATE`;
}

async function checkTenantsFree(tx: Tx, tenantIds: string[]) {
  const tenants = await tx.tenant.findMany({
    where: { id: { in: tenantIds } },
    include: { leaseLinks: { where: { lease: { status: "active" } }, select: { leaseId: true } } },
  });
  if (tenants.length !== tenantIds.length) throw new ValidationError("A selected tenant was not found.", "tenantIds");
  const bad = tenants.find((t) => t.deletedAt || !t.isActive);
  if (bad) throw new ValidationError(`${fullName(bad)} is archived or inactive.`, "tenantIds");
  const busy = tenants.find((t) => t.leaseLinks.length > 0);
  if (busy) throw new ValidationError(`${fullName(busy)} already has an active lease.`, "tenantIds");
}

async function checkWholePropertyConflict(tx: Tx, unit: { id: string; propertyId: string; isWholeProperty: boolean }) {
  const others = await tx.lease.findMany({
    where: { propertyId: unit.propertyId, status: "active", unitId: { not: unit.id } },
    include: { unit: { select: { isWholeProperty: true } } },
  });
  if (unit.isWholeProperty && others.length) {
    throw new ValidationError("Other units in this property have active leases, so the whole property cannot be leased.", "unitId");
  }
  if (others.some((o) => o.unit.isWholeProperty)) {
    throw new ValidationError("This property is already leased as a whole property.", "unitId");
  }
}

function checkCapacity(capacity: number | null, current: number, adding: number) {
  if (capacity !== null && current + adding > capacity) {
    throw new ValidationError(`Unit capacity exceeded. This unit can only hold ${capacity} tenant${capacity === 1 ? "" : "s"}.`, "tenantIds");
  }
}

/**
 * Assign tenant(s) to a unit (OpenKOS AssignTenantSheet / AssignUnitSheet).
 * If the unit already has an active lease, the tenants join it as co-tenants
 * and the lease terms stay as they are.
 */
export async function createLease(ctx: StaffContext, input: z.input<typeof leaseCreateInput>, ip?: string) {
  const d = leaseCreateInput.parse(input);
  const tenantIds = [...new Set(d.tenantIds)];
  const sdb = scopedDb(ctx);
  const unit = await sdb.unit.findFirst({
    where: { id: d.unitId, deletedAt: null, kind: { in: ["long_term", "both"] } },
    include: { property: true, leases: { where: { status: "active" }, select: { id: true } } },
  });
  if (!unit) throw new NotFoundError();
  authorize(ctx, unit.leases.length ? "leases.update" : "leases.create", { propertyId: unit.propertyId });
  const today = await companyToday(ctx.companyId);

  const result = await sdb.$transaction(async (tx) => {
    await lockUnit(tx, unit.id);
    const fresh = await tx.unit.findFirstOrThrow({
      where: { id: unit.id },
      include: { leases: { where: { status: "active" }, include: { _count: { select: { tenants: true } } } } },
    });
    if (fresh.status === "maintenance" || fresh.status === "unavailable") {
      throw new ValidationError("This unit is not available for lease.", "unitId");
    }
    if (unit.property.status === "archived") throw new ValidationError("This property is archived.", "unitId");
    await checkTenantsFree(tx, tenantIds);
    const existing = fresh.leases[0];

    if (existing) {
      checkCapacity(fresh.capacity, existing._count.tenants, tenantIds.length);
      await tx.lease.update({
        where: { id: existing.id },
        data: { tenants: { create: tenantIds.map((tenantId) => ({ tenantId, isPrimary: false })) } },
      });
      return { leaseId: existing.id, joined: true, created: 0 };
    }

    checkCapacity(fresh.capacity, 0, tenantIds.length);
    await checkWholePropertyConflict(tx, fresh);
    checkDualModeTerms(unit.kind, { startDate: d.startDate, endDate: d.endDate ?? null, continuesMonthToMonth: d.continuesMonthToMonth });
    if (!d.endDate) throw new ValidationError("Enter the lease end date.", "endDate");
    if (d.rent === undefined) throw new ValidationError("Enter the rent.", "rent");
    const reference = await nextNumber(plain(tx), ctx.companyId, "lease", Number(today.slice(0, 4)));
    const lease = await tx.lease.create({
      data: {
        companyId: ctx.companyId,
        propertyId: unit.propertyId,
        unitId: unit.id,
        reference,
        primaryTenantId: tenantIds[0],
        startDate: toDb(d.startDate),
        endDate: toDb(d.endDate),
        continuesMonthToMonth: d.continuesMonthToMonth,
        rentCents: d.rent,
        billingInterval: d.billingInterval,
        billingCount: d.billingCount,
        billingStrategy: d.billingStrategy,
        dueDay: d.billingInterval === "week" ? 1 : d.dueDay,
        prorate: d.prorate,
        depositCents: d.deposit ?? 0,
        depositReceivedOn: toDb(d.depositReceivedOn),
        paymentLinkUrl: d.paymentLinkUrl,
        notes: d.notes,
        createdById: ctx.userId,
        tenants: { create: tenantIds.map((tenantId, i) => ({ tenantId, isPrimary: i === 0 })) },
      },
    });
    // A unit that also takes short stays: the lease holds its nights on the calendar (D-081).
    if (holdsNights(unit.kind)) await holdLeaseNights(plain(tx), { id: lease.id, companyId: ctx.companyId, propertyId: unit.propertyId, unitId: unit.id, startDate: d.startDate, endDate: d.endDate }, ctx.userId);
    await tx.unit.update({ where: { id: unit.id }, data: { status: "occupied" } });
    await attachLeaseAgreement(plain(tx), lease, ctx.userId);
    const created = await generateForLease(plain(tx), lease.id, today);
    return { leaseId: lease.id, joined: false, created };
  }).catch(rethrowOverlap);

  await audit({
    action: result.joined ? "leases.add_tenants" : "leases.create",
    actorId: ctx.userId,
    companyId: ctx.companyId,
    targetType: "lease",
    targetId: result.leaseId,
    propertyId: unit.propertyId,
    meta: { tenantIds, invoicesCreated: result.created },
    ip,
  });
  return result;
}

// ───────────────────────── Edit ─────────────────────────

export const leaseUpdateInput = z.object({
  // Required: an older lease without one (month-to-month) gets one the first time it's edited (D-080).
  endDate: date("Enter the lease end date."),
  /** Left out: keep the lease's current setting. */
  continuesMonthToMonth: z.boolean().optional(),
  depositReceivedOn: optionalDate,
  paymentLinkUrl: paymentLink,
  notes: optionalText(4000),
  occupants: z
    .array(z.object({ name: z.string().trim().min(1, "Enter a name.").max(120), relationship: optionalText(60) }))
    .max(20)
    .default([]),
});

/** Edit what can change without a new term: end date, payment link, deposit received date, notes, occupants. */
export async function updateLease(ctx: StaffContext, id: string, input: z.input<typeof leaseUpdateInput>, ip?: string) {
  const d = leaseUpdateInput.parse(input);
  const sdb = scopedDb(ctx);
  const lease = await sdb.lease.findFirst({ where: { id }, include: { unit: { select: { kind: true } } } });
  if (!lease) throw new NotFoundError();
  authorize(ctx, "leases.update", { propertyId: lease.propertyId });
  const start = fromDb(lease.startDate);
  if (d.endDate < start) throw new ValidationError("The end date must be after the start date.", "endDate");
  const rolling = d.continuesMonthToMonth ?? lease.continuesMonthToMonth;
  const endChanged = d.endDate !== fromDb(lease.endDate);
  const rollingChanged = rolling !== lease.continuesMonthToMonth;
  if ((endChanged || rollingChanged) && lease.status !== "active") throw new ValidationError("Only an active lease's end date can change.", "endDate");
  if (lease.status === "active") checkDualModeTerms(lease.unit.kind, { startDate: start, endDate: d.endDate, continuesMonthToMonth: rolling });
  // A lease that continues month-to-month is billed past its end date, so later invoices are expected.
  if ((endChanged || rollingChanged) && !rolling) {
    const beyond = await sdb.invoice.count({
      where: { leaseId: id, kind: "rent", status: { not: "void" }, periodStart: { gt: toDb(d.endDate) } },
    });
    if (beyond) {
      throw new ValidationError("Invoices already exist after this date. Void them first, or use Move Out to end the lease early.", "endDate");
    }
  }
  await sdb.$transaction(async (tx) => {
    await tx.lease.update({
      where: { id },
      data: {
        endDate: toDb(d.endDate),
        continuesMonthToMonth: rolling,
        depositReceivedOn: toDb(d.depositReceivedOn),
        paymentLinkUrl: d.paymentLinkUrl,
        notes: d.notes,
        occupants: { deleteMany: {}, create: d.occupants },
      },
    });
    if (d.paymentLinkUrl !== lease.paymentLinkUrl) {
      // Open invoices that still carry the lease's old link get the new one.
      await tx.invoice.updateMany({
        where: { leaseId: id, status: { in: ["pending", "partial"] }, paymentLinkUrl: lease.paymentLinkUrl },
        data: { paymentLinkUrl: d.paymentLinkUrl },
      });
    }
    if (endChanged && lease.status === "active" && holdsNights(lease.unit.kind)) {
      await moveLeaseNights(plain(tx), { id, companyId: ctx.companyId, propertyId: lease.propertyId, unitId: lease.unitId, startDate: start, endDate: d.endDate }, ctx.userId);
    }
    if ((endChanged || rollingChanged) && lease.status === "active") await generateForLease(plain(tx), id, await companyToday(ctx.companyId));
  }).catch(rethrowOverlap);
  await audit({ action: "leases.update", actorId: ctx.userId, companyId: ctx.companyId, targetType: "lease", targetId: id, propertyId: lease.propertyId, ip });
}

// ───────────────────────── Renew ─────────────────────────

export const renewInput = z.object({
  rent: dollars("the new rent"),
  extensionValue: z.coerce.number({ message: "Enter how long to extend." }).int().min(1, "Enter at least 1.").max(120),
  extensionUnit: z.enum(["months", "years"]),
  confirmedOutstanding: z.boolean().default(false),
});

/** Renew: the old lease becomes Renewed and a new lease continues the day after it ends (OpenKOS RenewLease). */
export async function renewLease(ctx: StaffContext, id: string, input: z.input<typeof renewInput>, ip?: string) {
  const d = renewInput.parse(input);
  const sdb = scopedDb(ctx);
  const lease = await sdb.lease.findFirst({ where: { id }, include: { tenants: true, unit: true } });
  if (!lease) throw new NotFoundError();
  authorize(ctx, "leases.renew", { propertyId: lease.propertyId });
  if (lease.status !== "active" && lease.status !== "expired") throw new ValidationError("Only active or expired leases can be renewed.");
  // Only older leases without an end date are refused; a lease that continues month-to-month has one (D-080).
  if (!lease.endDate) {
    throw new ValidationError("This lease is month-to-month (no end date), so there is nothing to renew. Edit it to set an end date first.");
  }
  const leaseEnd = fromDb(lease.endDate);
  if (lease.unit.status === "maintenance" || lease.unit.status === "unavailable") throw new ValidationError("This unit is not available for lease.");
  const today = await companyToday(ctx.companyId);
  const overdue = await sdb.invoice.aggregate({
    where: { leaseId: id, status: { in: ["pending", "partial"] }, dueDate: { lt: toDb(today) } },
    _sum: { totalCents: true, paidCents: true },
  });
  const balance = (overdue._sum.totalCents ?? 0) - (overdue._sum.paidCents ?? 0);
  if (balance > 0 && !d.confirmedOutstanding) {
    throw new ValidationError("This lease has an overdue balance. Confirm to renew anyway.", "confirmedOutstanding");
  }
  const months = d.extensionUnit === "years" ? d.extensionValue * 12 : d.extensionValue;
  let newStart = addDays(leaseEnd, 1);
  let newEnd = addDays(addMonths(newStart, months), -1);
  checkDualModeTerms(lease.unit.kind, { startDate: newStart, endDate: newEnd, continuesMonthToMonth: lease.continuesMonthToMonth });

  const newId = await sdb.$transaction(async (tx) => {
    await lockUnit(tx, lease.unitId);
    const other = await tx.lease.count({ where: { unitId: lease.unitId, status: "active", id: { not: id } } });
    if (other) throw new ValidationError("This unit already has another active lease.");
    if (lease.continuesMonthToMonth) {
      // Holdover months past the end date were billed on this lease. Unpaid ones are voided and the new
      // lease bills them at the new rent; if any were paid, the new term starts after the last of them.
      await tx.invoice.updateMany({
        where: { leaseId: id, kind: "rent", status: "pending", paidCents: 0, periodStart: { gt: toDb(leaseEnd) } },
        data: { status: "void", voidedAt: new Date(), voidedById: ctx.userId, voidReason: "Lease renewed" },
      });
      const lastKept = await tx.invoice.findFirst({
        where: { leaseId: id, kind: "rent", status: { not: "void" }, periodStart: { gt: toDb(leaseEnd) }, periodEnd: { not: null } },
        orderBy: { periodEnd: "desc" },
        select: { periodEnd: true },
      });
      if (lastKept?.periodEnd) {
        newStart = addDays(fromDb(lastKept.periodEnd), 1);
        newEnd = addDays(addMonths(newStart, months), -1);
      }
    }
    await tx.lease.update({ where: { id }, data: { status: "renewed" } });
    const reference = await nextNumber(plain(tx), ctx.companyId, "lease", Number(today.slice(0, 4)));
    const next = await tx.lease.create({
      data: {
        companyId: ctx.companyId,
        propertyId: lease.propertyId,
        unitId: lease.unitId,
        reference,
        previousLeaseId: id,
        primaryTenantId: lease.primaryTenantId,
        startDate: toDb(newStart),
        endDate: toDb(newEnd),
        continuesMonthToMonth: lease.continuesMonthToMonth,
        rentCents: d.rent,
        billingInterval: lease.billingInterval,
        billingCount: lease.billingCount,
        billingStrategy: lease.billingStrategy,
        dueDay: lease.dueDay,
        prorate: lease.prorate,
        // The deposit carries forward to the new term and is settled at final move-out (D-038).
        depositCents: lease.depositCents,
        depositReceivedOn: lease.depositReceivedOn,
        paymentLinkUrl: lease.paymentLinkUrl,
        ...carryLateFee(lease),
        createdById: ctx.userId,
        tenants: { create: lease.tenants.map((t) => ({ tenantId: t.tenantId, isPrimary: t.isPrimary })) },
      },
    });
    if (holdsNights(lease.unit.kind)) {
      // The old block ends where the old lease's last day starts ([) ranges), so the new one starts
      // there too: no single free night between the two terms.
      await holdLeaseNights(plain(tx), { id: next.id, companyId: ctx.companyId, propertyId: lease.propertyId, unitId: lease.unitId, startDate: leaseEnd, endDate: newEnd }, ctx.userId, "form");
    }
    await attachLeaseAgreement(plain(tx), next, ctx.userId);
    await tx.unit.update({ where: { id: lease.unitId }, data: { status: "occupied" } });
    await generateForLease(plain(tx), next.id, today);
    return next.id;
  }).catch(rethrowOverlap);
  await audit({
    action: "leases.renew",
    actorId: ctx.userId,
    companyId: ctx.companyId,
    targetType: "lease",
    targetId: id,
    propertyId: lease.propertyId,
    meta: { newLeaseId: newId, rentCents: d.rent, endDate: newEnd },
    ip,
  });
  return { leaseId: newId };
}

// ───────────────────────── Deposit settlement ─────────────────────────

export const settlementInput = z.object({
  settledOn: date("Enter the settlement date."),
  deductions: z
    .array(
      z.object({
        reason: z.string().trim().min(1, "Enter a reason.").max(120),
        description: optionalText(500),
        amount: dollars("an amount"),
      }),
    )
    .max(30)
    .default([]),
  refundReference: optionalText(120),
  notes: optionalText(2000),
  finalize: z.boolean().default(false),
});

async function writeSettlement(tx: Tx, ctx: StaffContext, leaseId: string, d: z.output<typeof settlementInput>) {
  const lease = await tx.lease.findFirst({ where: { id: leaseId }, include: { depositSettlement: true } });
  if (!lease) throw new NotFoundError();
  if (lease.status !== "terminated") throw new ValidationError("Only ended (moved-out) leases can have a deposit settlement.");
  if (lease.depositCents <= 0) throw new ValidationError("This lease has no security deposit to settle.");
  if (lease.depositSettlement?.status === "settled") {
    throw new ValidationError("This deposit settlement is already settled and cannot be changed.");
  }
  const deducted = d.deductions.reduce((n, x) => n + x.amount, 0);
  if (deducted > lease.depositCents) throw new ValidationError("Deductions cannot be more than the deposit held.", "deductions");
  const data = {
    status: d.finalize ? ("settled" as const) : ("draft" as const),
    heldCents: lease.depositCents,
    refundCents: lease.depositCents - deducted,
    settledOn: toDb(d.settledOn),
    refundReference: d.refundReference,
    notes: d.notes,
    settledById: ctx.userId,
  };
  const deductions = d.deductions.map((x) => ({ reason: x.reason, description: x.description, amountCents: x.amount }));
  await tx.lease.update({
    where: { id: leaseId },
    data: {
      depositSettlement: {
        upsert: {
          create: { ...data, deductions: { create: deductions } },
          update: { ...data, deductions: { deleteMany: {}, create: deductions } },
        },
      },
    },
  });
  return { propertyId: lease.propertyId, refundCents: data.refundCents, status: data.status };
}

/** Save a draft or final deposit settlement with itemized deductions (U.S. states require an itemized statement). */
export async function settleDeposit(ctx: StaffContext, leaseId: string, input: z.input<typeof settlementInput>, ip?: string) {
  const d = settlementInput.parse(input);
  const sdb = scopedDb(ctx);
  const lease = await sdb.lease.findFirst({ where: { id: leaseId }, select: { propertyId: true } });
  if (!lease) throw new NotFoundError();
  authorize(ctx, "leases.move_out", { propertyId: lease.propertyId });
  const r = await sdb.$transaction((tx) => writeSettlement(tx, ctx, leaseId, d));
  await audit({
    action: d.finalize ? "leases.deposit_settled" : "leases.deposit_draft",
    actorId: ctx.userId,
    companyId: ctx.companyId,
    targetType: "lease",
    targetId: leaseId,
    propertyId: r.propertyId,
    meta: { refundCents: r.refundCents, deductions: d.deductions.length },
    ip,
  });
}

// ───────────────────────── Move out / move to another unit ─────────────────────────

export const moveOutInput = z.object({
  moveOutDate: date("Enter the move-out date."),
  reason: z.enum(MOVE_OUT_REASONS).optional(),
  notes: optionalText(2000),
  settlement: settlementInput.omit({ finalize: true }).optional(),
  targetUnitId: z.string().optional(),
  targetRent: dollars("the rent for the new unit").optional(),
});

/**
 * Move out (OpenKOS MoveOutLease). The lease ends on the move-out date and
 * becomes Terminated; unpaid invoices for periods after that date are voided;
 * the unit becomes available. With a target unit, the tenants move: they join
 * the target's lease, or a new lease starts there the day after the last
 * period already billed (so no day is billed twice). D-037.
 */
export async function moveOutLease(ctx: StaffContext, id: string, input: z.input<typeof moveOutInput>, ip?: string) {
  const d = moveOutInput.parse(input);
  const sdb = scopedDb(ctx);
  const lease = await sdb.lease.findFirst({ where: { id }, include: { tenants: true, unit: true } });
  if (!lease) throw new NotFoundError();
  authorize(ctx, "leases.move_out", { propertyId: lease.propertyId });
  if (lease.status !== "active" && lease.status !== "expired") throw new ValidationError("This lease has already ended.");
  if (d.moveOutDate < fromDb(lease.startDate)) {
    throw new ValidationError("The move-out date must be on or after the start date.", "moveOutDate");
  }
  const transfer = Boolean(d.targetUnitId);
  if (transfer && d.settlement) throw new ValidationError("A deposit cannot be settled while moving to another unit.", "settlement");
  const target = transfer
    ? await sdb.unit.findFirst({
        where: { id: d.targetUnitId, deletedAt: null, kind: { in: ["long_term", "both"] } },
        include: { leases: { where: { status: "active" }, include: { tenants: true } } },
      })
    : null;
  if (transfer && !target) throw new NotFoundError();
  if (target) {
    authorize(ctx, "leases.create", { propertyId: target.propertyId });
    if (target.id === lease.unitId) throw new ValidationError("Cannot move to the same unit.", "targetUnitId");
    if (target.status === "maintenance" || target.status === "unavailable") {
      throw new ValidationError("Target unit is not available for lease.", "targetUnitId");
    }
  }
  const today = await companyToday(ctx.companyId);

  const result = await sdb.$transaction(async (tx) => {
    await lockUnit(tx, lease.unitId);
    if (target) await lockUnit(tx, target.id);
    await tx.lease.update({
      where: { id },
      data: {
        status: "terminated",
        endDate: toDb(d.moveOutDate),
        terminationDate: toDb(today),
        moveOutReason: d.reason ?? (transfer ? "voluntary_move" : null),
        notes: d.notes ?? lease.notes,
      },
    });
    // Its calendar nights reopen (D-081): all of them, or those after a move-out still ahead.
    if (d.moveOutDate > fromDb(lease.startDate) && d.moveOutDate > today && holdsNights(lease.unit.kind)) {
      await moveLeaseNights(plain(tx), { id, companyId: ctx.companyId, propertyId: lease.propertyId, unitId: lease.unitId, startDate: fromDb(lease.startDate), endDate: d.moveOutDate }, ctx.userId);
    } else {
      await releaseLeaseNights(plain(tx), id, ctx.userId);
    }
    const voided = await tx.invoice.updateMany({
      where: { leaseId: id, status: "pending", paidCents: 0, periodStart: { gt: toDb(d.moveOutDate) } },
      data: { status: "void", voidedAt: new Date(), voidedById: ctx.userId, voidReason: `Lease ended ${d.moveOutDate}` },
    });
    if (d.settlement) await writeSettlement(tx, ctx, id, { ...d.settlement, finalize: false });
    const stillLeased = await tx.lease.count({ where: { unitId: lease.unitId, status: "active" } });
    if (!stillLeased && lease.unit.status !== "maintenance") {
      await tx.unit.update({ where: { id: lease.unitId }, data: { status: "available" } });
    }

    let newLeaseId: string | null = null;
    if (target) {
      const existing = target.leases[0];
      const tenantIds = lease.tenants.map((t) => t.tenantId);
      if (existing) {
        const incoming = tenantIds.filter((t) => !existing.tenants.some((e) => e.tenantId === t));
        checkCapacity(target.capacity, existing.tenants.length, incoming.length);
        await tx.lease.update({
          where: { id: existing.id },
          data: { tenants: { create: incoming.map((tenantId) => ({ tenantId, isPrimary: false })) } },
        });
        newLeaseId = existing.id;
      } else {
        checkCapacity(target.capacity, 0, tenantIds.length);
        await checkWholePropertyConflict(tx, target);
        const lastBilled = await tx.invoice.findFirst({
          where: { leaseId: id, kind: "rent", status: { not: "void" }, periodEnd: { not: null } },
          orderBy: { periodEnd: "desc" },
          select: { periodEnd: true },
        });
        const dayAfter = addDays(d.moveOutDate, 1);
        const start = lastBilled?.periodEnd ? maxDate(dayAfter, addDays(fromDb(lastBilled.periodEnd), 1)) : dayAfter;
        const endDate = lease.endDate && fromDb(lease.endDate) > start ? fromDb(lease.endDate) : null;
        checkDualModeTerms(target.kind, { startDate: start, endDate, continuesMonthToMonth: lease.continuesMonthToMonth });
        const reference = await nextNumber(plain(tx), ctx.companyId, "lease", Number(today.slice(0, 4)));
        const created = await tx.lease.create({
          data: {
            companyId: ctx.companyId,
            propertyId: target.propertyId,
            unitId: target.id,
            reference,
            primaryTenantId: lease.primaryTenantId,
            startDate: toDb(start),
            endDate: toDb(endDate),
            continuesMonthToMonth: lease.continuesMonthToMonth,
            rentCents: d.targetRent ?? lease.rentCents,
            billingInterval: lease.billingInterval,
            billingCount: lease.billingCount,
            billingStrategy: lease.billingStrategy,
            dueDay: lease.dueDay,
            prorate: lease.prorate,
            depositCents: lease.depositCents,
            depositReceivedOn: lease.depositReceivedOn,
            paymentLinkUrl: lease.paymentLinkUrl,
            ...carryLateFee(lease),
            notes: `Moved from ${lease.unit.name} on ${d.moveOutDate}`,
            createdById: ctx.userId,
            tenants: { create: lease.tenants.map((t) => ({ tenantId: t.tenantId, isPrimary: t.isPrimary })) },
          },
        });
        newLeaseId = created.id;
        if (holdsNights(target.kind) && endDate) {
          await holdLeaseNights(plain(tx), { id: created.id, companyId: ctx.companyId, propertyId: target.propertyId, unitId: target.id, startDate: start, endDate }, ctx.userId, "targetUnitId");
        }
        await attachLeaseAgreement(plain(tx), created, ctx.userId);
        await generateForLease(plain(tx), created.id, today);
      }
      await tx.unit.update({ where: { id: target.id }, data: { status: "occupied" } });
    }
    return { voided: voided.count, newLeaseId };
  }).catch(rethrowOverlap);

  await audit({
    action: transfer ? "leases.move_unit" : "leases.move_out",
    actorId: ctx.userId,
    companyId: ctx.companyId,
    targetType: "lease",
    targetId: id,
    propertyId: lease.propertyId,
    meta: { moveOutDate: d.moveOutDate, reason: d.reason ?? null, invoicesVoided: result.voided, newLeaseId: result.newLeaseId },
    ip,
  });
  return result;
}
