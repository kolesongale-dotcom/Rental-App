import "server-only";
import { z } from "zod";
import { authorize, can, canProperty } from "@/lib/permissions/authorize";
import type { StaffContext } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import { db } from "@/lib/db";
import { addDays, addMonths, endOfMonth, fromDb, isISODate, startOfMonth, toDb, type ISODate } from "@/lib/dates";
import type { Prisma } from "@/generated/prisma/client";
import { companyToday } from "../company";
import { fullName } from "./tenants";

/**
 * Long-term dashboard and reports (adapted from OpenKOS dashboard overview +
 * financial, Apache-2.0). Every number goes through the property scope, and
 * each block appears only for users who may see that module.
 */

const sum = (v: number | null | undefined) => v ?? 0;

export async function ltOverview(ctx: StaffContext, propertyId: string | null) {
  authorize(ctx, "lt.dashboard.view");
  const sdb = scopedDb(ctx);
  const today = await companyToday(ctx.companyId);
  const monthStart = toDb(startOfMonth(today));
  const monthEnd = toDb(endOfMonth(today));
  const prop = propertyId ? { propertyId } : {};
  const open = { status: { in: ["pending", "partial"] as ("pending" | "partial")[] } };

  const units = can(ctx, "units.view")
    ? await sdb.unit.groupBy({ by: ["status"], where: { kind: { in: ["long_term", "both"] }, deletedAt: null, ...prop }, _count: true })
    : null;
  const unitCount = (s: string) => units?.find((u) => u.status === s)?._count ?? 0;
  const totalUnits = units?.reduce((a, u) => a + u._count, 0) ?? 0;

  const [billed, overdue, dueToday] = can(ctx, "invoices.view")
    ? await Promise.all([
        sdb.invoice.aggregate({ where: { ...prop, status: { not: "void" }, dueDate: { gte: monthStart, lte: monthEnd } }, _sum: { totalCents: true, paidCents: true } }),
        sdb.invoice.aggregate({ where: { ...prop, ...open, dueDate: { lt: toDb(today) } }, _sum: { totalCents: true, paidCents: true }, _count: true }),
        sdb.invoice.aggregate({ where: { ...prop, ...open, dueDate: toDb(today) }, _sum: { totalCents: true, paidCents: true }, _count: true }),
      ])
    : [null, null, null];

  const [collected, pending] = can(ctx, "payments.view")
    ? await Promise.all([
        sdb.payment.aggregate({ where: { ...prop, status: "confirmed", receivedOn: { gte: monthStart, lte: monthEnd } }, _sum: { amountCents: true } }),
        sdb.payment.aggregate({ where: { ...prop, status: "pending" }, _sum: { amountCents: true }, _count: true }),
      ])
    : [null, null];

  const spent = can(ctx, "expenses.view")
    ? await sdb.expense.aggregate({ where: { ...prop, status: "active", incurredOn: { gte: monthStart, lte: monthEnd } }, _sum: { amountCents: true } })
    : null;

  const tickets = can(ctx, "maintenance.view")
    ? await sdb.maintenanceTicket.groupBy({ by: ["priority"], where: { ...prop, deletedAt: null, status: { in: ["reported", "in_progress"] } }, _count: true })
    : null;

  const ending = can(ctx, "leases.view")
    ? await sdb.lease.findMany({
        // Leases that continue month-to-month don't end there, so they aren't listed (D-080).
        where: { ...prop, status: "active", continuesMonthToMonth: false, endDate: { gte: toDb(today), lte: toDb(addDays(today, 60)) } },
        orderBy: { endDate: "asc" },
        take: 5,
        select: { id: true, reference: true, endDate: true, unit: { select: { name: true } }, property: { select: { name: true } }, primaryTenant: { select: { firstName: true, lastName: true } } },
      })
    : null;

  const openTickets = tickets?.reduce((a, t) => a + t._count, 0) ?? 0;
  const pressing = tickets?.filter((t) => t.priority === "urgent" || t.priority === "high").reduce((a, t) => a + t._count, 0) ?? 0;

  return {
    today,
    units: units
      ? {
          total: totalUnits,
          occupied: unitCount("occupied"),
          available: unitCount("available"),
          maintenance: unitCount("maintenance"),
          occupancyPct: totalUnits ? Math.round((unitCount("occupied") / totalUnits) * 100) : null,
        }
      : null,
    rent: billed
      ? {
          billedCents: sum(billed._sum.totalCents),
          paidCents: sum(billed._sum.paidCents),
          overdueCount: overdue!._count,
          overdueCents: sum(overdue!._sum.totalCents) - sum(overdue!._sum.paidCents),
          dueTodayCount: dueToday!._count,
          dueTodayCents: sum(dueToday!._sum.totalCents) - sum(dueToday!._sum.paidCents),
        }
      : null,
    payments: collected ? { collectedCents: sum(collected._sum.amountCents), pendingCount: pending!._count, pendingCents: sum(pending!._sum.amountCents) } : null,
    expenses: spent ? { thisMonthCents: sum(spent._sum.amountCents) } : null,
    maintenance: tickets ? { open: openTickets, pressing } : null,
    leasesEnding: ending?.map((l) => ({ id: l.id, reference: l.reference, endDate: fromDb(l.endDate)!, unit: l.unit.name, property: l.property.name, tenant: fullName(l.primaryTenant) })) ?? null,
    activity: await recentActivity(ctx, propertyId),
  };
}

export type LtOverview = Awaited<ReturnType<typeof ltOverview>>;

// ───────────────────────── Activity ─────────────────────────

const ACTIVITY: Record<string, { text: string; perm: string; href?: (id: string) => string }> = {
  "leases.renew": { text: "renewed a lease", perm: "leases.view", href: (id) => `/lt/leases/${id}` },
  "leases.update": { text: "updated a lease", perm: "leases.view", href: (id) => `/lt/leases/${id}` },
  "invoices.create": { text: "created an invoice", perm: "invoices.view", href: (id) => `/lt/invoices/${id}` },
  "invoices.adjust": { text: "adjusted an invoice", perm: "invoices.view", href: (id) => `/lt/invoices/${id}` },
  "invoices.void": { text: "voided an invoice", perm: "invoices.view", href: (id) => `/lt/invoices/${id}` },
  "payments.record": { text: "recorded a payment", perm: "payments.view", href: (id) => `/lt/payments/${id}` },
  "payments.void": { text: "voided a payment", perm: "payments.view", href: (id) => `/lt/payments/${id}` },
  "reminders.send": { text: "sent a rent reminder", perm: "invoices.view" },
  "maintenance.create": { text: "reported a maintenance issue", perm: "maintenance.view", href: (id) => `/lt/maintenance/${id}` },
  "maintenance.in_progress": { text: "started a maintenance ticket", perm: "maintenance.view", href: (id) => `/lt/maintenance/${id}` },
  "maintenance.resolved": { text: "resolved a maintenance ticket", perm: "maintenance.view", href: (id) => `/lt/maintenance/${id}` },
  "maintenance.cancelled": { text: "cancelled a maintenance ticket", perm: "maintenance.view", href: (id) => `/lt/maintenance/${id}` },
  "expenses.create": { text: "recorded an expense", perm: "expenses.view" },
  "expenses.void": { text: "voided an expense", perm: "expenses.view" },
  "expenses.recurring_recorded": { text: "recorded a recurring bill", perm: "expenses.view" },
  "documents.upload": { text: "uploaded a document", perm: "properties.view" },
};

/** Latest work in the properties the user can see (OpenKOS dashboard activity feed). */
async function recentActivity(ctx: StaffContext, propertyId: string | null) {
  const actions = Object.keys(ACTIVITY).filter((a) => can(ctx, ACTIVITY[a].perm));
  if (!actions.length) return [];
  const where: Prisma.AuditLogWhereInput = {
    companyId: ctx.companyId,
    action: { in: actions },
    ...(propertyId ? { propertyId } : ctx.propertyScope.all ? {} : { propertyId: { in: [...ctx.propertyScope.ids] } }),
  };
  const logs = await db.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, take: 8, select: { id: true, action: true, targetId: true, propertyId: true, createdAt: true, actor: { select: { name: true } } } });
  const names = new Map(
    (await scopedDb(ctx).property.findMany({ where: { id: { in: [...new Set(logs.map((l) => l.propertyId).filter((x): x is string => !!x))] } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]),
  );
  return logs
    .filter((l) => !l.propertyId || canProperty(ctx, l.propertyId))
    .map((l) => {
      const a = ACTIVITY[l.action];
      return {
        id: l.id,
        who: l.actor?.name ?? "Automatic",
        text: a.text,
        property: l.propertyId ? (names.get(l.propertyId) ?? null) : null,
        href: a.href && l.targetId ? a.href(l.targetId) : null,
        at: l.createdAt.toISOString(),
      };
    });
}

// ───────────────────────── Financial report ─────────────────────────

export const PERIODS = ["month", "quarter", "year", "last_year", "custom"] as const;

export const reportParams = z.object({
  period: z.enum(PERIODS).catch("year"),
  from: z.string().optional(),
  to: z.string().optional(),
  property: z.string().optional(),
});

export function periodRange(period: (typeof PERIODS)[number], today: ISODate, from?: string, to?: string): { from: ISODate; to: ISODate } {
  const y = today.slice(0, 4);
  if (period === "month") return { from: startOfMonth(today), to: endOfMonth(today) };
  if (period === "quarter") {
    const q = Math.floor((Number(today.slice(5, 7)) - 1) / 3);
    const start = `${y}-${String(q * 3 + 1).padStart(2, "0")}-01`;
    return { from: start, to: endOfMonth(addMonths(start, 2)) };
  }
  if (period === "last_year") return { from: `${Number(y) - 1}-01-01`, to: `${Number(y) - 1}-12-31` };
  if (period === "custom" && from && to && isISODate(from) && isISODate(to) && from <= to) return { from, to };
  return { from: `${y}-01-01`, to: `${y}-12-31` };
}

/**
 * Income and expenses for a period. Income is cash received (confirmed
 * payments by date received); expenses are recorded, not voided, by date spent.
 * Expenses are also grouped by Schedule E line for tax time.
 */
export async function financialReport(ctx: StaffContext, raw: Record<string, string>) {
  authorize(ctx, "lt.reports.view");
  const p = reportParams.parse(raw);
  const today = await companyToday(ctx.companyId);
  const range = periodRange(p.period, today, p.from, p.to);
  const propertyId = p.property && canProperty(ctx, p.property) ? p.property : null;
  const prop = propertyId ? { propertyId } : {};
  const sdb = scopedDb(ctx);
  const inRange = { gte: toDb(range.from), lte: toDb(range.to) };
  const showIncome = can(ctx, "payments.view");
  const showExpenses = can(ctx, "expenses.view");

  const [properties, income, spent, billed, payments, expenses, categories] = await Promise.all([
    sdb.property.findMany({ where: { deletedAt: null, ...(propertyId ? { id: propertyId } : {}) }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    showIncome ? sdb.payment.groupBy({ by: ["propertyId"], where: { ...prop, status: "confirmed", receivedOn: inRange }, _sum: { amountCents: true } }) : [],
    showExpenses ? sdb.expense.groupBy({ by: ["propertyId"], where: { ...prop, status: "active", incurredOn: inRange }, _sum: { amountCents: true } }) : [],
    can(ctx, "invoices.view") ? sdb.invoice.aggregate({ where: { ...prop, status: { not: "void" }, dueDate: inRange }, _sum: { totalCents: true, paidCents: true } }) : null,
    showIncome ? sdb.payment.findMany({ where: { ...prop, status: "confirmed", receivedOn: inRange }, select: { receivedOn: true, amountCents: true } }) : [],
    showExpenses ? sdb.expense.findMany({ where: { ...prop, status: "active", incurredOn: inRange }, select: { incurredOn: true, amountCents: true, categoryId: true } }) : [],
    showExpenses ? sdb.expenseCategory.findMany({ select: { id: true, name: true, scheduleELine: true, sortOrder: true } }) : [],
  ]);

  const incomeBy = new Map(income.map((r) => [r.propertyId, sum(r._sum.amountCents)]));
  const spentBy = new Map(spent.map((r) => [r.propertyId, sum(r._sum.amountCents)]));
  const byProperty = properties
    .map((pr) => ({ id: pr.id, name: pr.name, incomeCents: incomeBy.get(pr.id) ?? 0, expenseCents: spentBy.get(pr.id) ?? 0 }))
    .map((r) => ({ ...r, netCents: r.incomeCents - r.expenseCents }));

  const months: { month: string; incomeCents: number; expenseCents: number; netCents: number }[] = [];
  for (let m = startOfMonth(range.from); m <= range.to && months.length < 36; m = addMonths(m, 1)) months.push({ month: m.slice(0, 7), incomeCents: 0, expenseCents: 0, netCents: 0 });
  const monthRow = (d: Date) => months.find((r) => r.month === fromDb(d).slice(0, 7));
  for (const pay of payments) {
    const r = monthRow(pay.receivedOn);
    if (r) r.incomeCents += pay.amountCents;
  }
  const byCategoryMap = new Map<string, number>();
  for (const e of expenses) {
    const r = monthRow(e.incurredOn);
    if (r) r.expenseCents += e.amountCents;
    byCategoryMap.set(e.categoryId, (byCategoryMap.get(e.categoryId) ?? 0) + e.amountCents);
  }
  for (const r of months) r.netCents = r.incomeCents - r.expenseCents;
  const byCategory = categories
    .filter((c) => byCategoryMap.has(c.id))
    .sort((a, b) => (a.scheduleELine ?? 99) - (b.scheduleELine ?? 99) || a.sortOrder - b.sortOrder)
    .map((c) => ({ id: c.id, name: c.name, line: c.scheduleELine, cents: byCategoryMap.get(c.id)! }));

  const incomeCents = byProperty.reduce((a, r) => a + r.incomeCents, 0);
  const expenseCents = byProperty.reduce((a, r) => a + r.expenseCents, 0);
  return {
    period: p.period,
    range,
    propertyId,
    showIncome,
    showExpenses,
    totals: {
      incomeCents,
      expenseCents,
      netCents: incomeCents - expenseCents,
      billedCents: billed ? sum(billed._sum.totalCents) : null,
      billedPaidCents: billed ? sum(billed._sum.paidCents) : null,
    },
    byProperty,
    byMonth: months,
    byCategory,
  };
}

export type FinancialReport = Awaited<ReturnType<typeof financialReport>>;

/** Excel-friendly CSV (UTF-8 with BOM, MM/DD/YYYY, plain amounts) of the report. */
export function reportCsv(r: FinancialReport) {
  const money = (c: number) => (c / 100).toFixed(2);
  const us = (d: ISODate) => `${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(0, 4)}`;
  const q = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const rows: string[][] = [["Income and expenses", `${us(r.range.from)} to ${us(r.range.to)}`], []];
  rows.push(["Property", "Income", "Expenses", "Net"]);
  for (const p of r.byProperty) rows.push([p.name, money(p.incomeCents), money(p.expenseCents), money(p.netCents)]);
  rows.push(["Total", money(r.totals.incomeCents), money(r.totals.expenseCents), money(r.totals.netCents)], []);
  rows.push(["Schedule E line", "Category", "Expenses"]);
  for (const c of r.byCategory) rows.push([c.line ? String(c.line) : "", c.name, money(c.cents)]);
  rows.push([], ["Month", "Income", "Expenses", "Net"]);
  for (const m of r.byMonth) rows.push([m.month, money(m.incomeCents), money(m.expenseCents), money(m.netCents)]);
  return "﻿" + rows.map((row) => row.map(q).join(",")).join("\r\n") + "\r\n";
}
