import "server-only";
import { db } from "@/lib/db";
import { addMonths, endOfMonth, fromDb, toDb, todayIn, type ISODate } from "@/lib/dates";
import { rentSchedule, type LeaseTerms } from "@/lib/leases/schedule";
import type { Invoice, InvoiceStatus, Lease, Prisma } from "@/generated/prisma/client";
import { nextNumber } from "../company";

/**
 * Rent invoice generation (adapted from OpenKOS GenerateInvoices, Apache-2.0).
 * Idempotent: one rent invoice per (lease, period start), enforced by a unique
 * index; a per-lease advisory lock serializes concurrent runs. Runs daily from
 * the scheduler and right after a lease is created, renewed or moved.
 * Horizon: periods starting before the end of the month two months ahead
 * (OpenKOS; keeps reminders ahead of invoices).
 */

type Tx = Prisma.TransactionClient;

export function generationHorizon(today: ISODate): ISODate {
  return endOfMonth(addMonths(today, 2));
}

export function leaseTerms(
  l: Pick<Lease, "startDate" | "endDate" | "continuesMonthToMonth" | "rentCents" | "billingInterval" | "billingCount" | "billingStrategy" | "dueDay" | "prorate">,
): LeaseTerms {
  return {
    startDate: fromDb(l.startDate),
    // D-080: a lease that continues month-to-month is billed as open-ended. The schedule stops at
    // endDate, so leaving it set would keep the lease active but silently stop invoicing it.
    endDate: l.continuesMonthToMonth ? null : fromDb(l.endDate),
    rentCents: l.rentCents,
    interval: l.billingInterval,
    count: l.billingCount,
    strategy: l.billingStrategy,
    dueDay: l.dueDay,
    prorate: l.prorate,
  };
}

/** Create any missing rent invoices for one lease. Returns how many were created. */
export async function generateForLease(tx: Tx, leaseId: string, today: ISODate): Promise<number> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"invoices:" + leaseId}))`;
  const lease = await tx.lease.findUnique({ where: { id: leaseId } });
  if (!lease || lease.status !== "active") return 0;
  const periods = rentSchedule(leaseTerms(lease), generationHorizon(today));
  if (periods.length === 0) return 0;
  const existing = await tx.invoice.findMany({
    where: { leaseId, kind: "rent", periodStart: { not: null } },
    select: { periodStart: true },
  });
  const have = new Set(existing.map((i) => fromDb(i.periodStart!)));
  let created = 0;
  for (const p of periods) {
    if (have.has(p.periodStart)) continue;
    const number = await nextNumber(tx, lease.companyId, "invoice", Number(today.slice(0, 4)));
    await tx.invoice.create({
      data: {
        companyId: lease.companyId,
        propertyId: lease.propertyId,
        leaseId,
        number,
        kind: "rent",
        periodStart: toDb(p.periodStart),
        periodEnd: toDb(p.periodEnd),
        issueDate: toDb(today),
        dueDate: toDb(p.dueDate),
        totalCents: p.amountCents,
        status: p.amountCents === 0 ? "paid" : "pending",
        paymentLinkUrl: lease.paymentLinkUrl,
        lines: { create: [{ kind: "rent", description: p.description, amountCents: p.amountCents }] },
      },
    });
    created++;
  }
  return created;
}

/** Daily job: every active lease in every company. Safe to run twice. */
export async function generateAllInvoices(now = new Date()): Promise<{ created: number; leases: number }> {
  const leases = await db.lease.findMany({
    where: { status: "active" },
    select: { id: true, company: { select: { timeZone: true } } },
  });
  let created = 0;
  for (const l of leases) {
    created += await db.$transaction((tx) => generateForLease(tx, l.id, todayIn(l.company.timeZone, now)));
  }
  return { created, leases: leases.length };
}

/**
 * Daily job: active fixed-term leases past their end date become Expired (OpenKOS never set this; risk R-4).
 * Leases that continue month-to-month stay active and keep billing (D-080).
 */
export async function expireLeases(now = new Date()): Promise<number> {
  const companies = await db.company.findMany({ select: { id: true, timeZone: true } });
  let n = 0;
  for (const c of companies) {
    const today = todayIn(c.timeZone, now);
    const { count } = await db.lease.updateMany({
      where: { companyId: c.id, status: "active", continuesMonthToMonth: false, endDate: { lt: toDb(today) } },
      data: { status: "expired" },
    });
    n += count;
  }
  return n;
}

// ───────────────────────── Status and display ─────────────────────────

/** Stored status from the cached amounts (OpenKOS recalculateStatus). Void is final. */
export function statusFor(inv: Pick<Invoice, "status" | "totalCents" | "paidCents">): InvoiceStatus {
  if (inv.status === "void") return "void";
  if (inv.paidCents >= inv.totalCents) return "paid";
  if (inv.paidCents > 0) return "partial";
  return "pending";
}

export type DisplayStatus = InvoiceStatus | "overdue" | "upcoming";

/** What the UI shows: unpaid past the due date is Overdue; not yet started is Upcoming. */
export function displayStatus(
  inv: { status: InvoiceStatus; dueDate: Date; periodStart: Date | null; issueDate: Date },
  today: ISODate,
): DisplayStatus {
  if (inv.status === "pending" || inv.status === "partial") {
    if (fromDb(inv.dueDate) < today) return "overdue";
    if (inv.status === "pending" && fromDb(inv.periodStart ?? inv.issueDate) > today) return "upcoming";
  }
  return inv.status;
}

/** Recompute the cached total from lines + adjustments and refresh the status (inside a transaction). */
export async function refreshInvoice(tx: Tx, invoiceId: string) {
  const [lines, adjustments, inv] = await Promise.all([
    tx.invoiceLine.aggregate({ where: { invoiceId }, _sum: { amountCents: true } }),
    tx.invoiceAdjustment.aggregate({ where: { invoiceId }, _sum: { amountCents: true } }),
    tx.invoice.findUniqueOrThrow({ where: { id: invoiceId } }),
  ]);
  const totalCents = (lines._sum.amountCents ?? 0) + (adjustments._sum.amountCents ?? 0);
  const status = statusFor({ ...inv, totalCents });
  if (totalCents !== inv.totalCents || status !== inv.status) {
    await tx.invoice.update({ where: { id: invoiceId }, data: { totalCents, status } });
  }
}
