import "server-only";
import { authorize, can, canProperty } from "@/lib/permissions/authorize";
import type { StaffContext } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import { addDays, addMonths, daysBetweenInclusive, endOfMonth, fromDb, startOfMonth, toDb, type ISODate } from "@/lib/dates";
import { companyToday } from "../company";
import { periodRange, reportParams } from "../lt/dashboard";

/**
 * Short-term performance for a period (D-069).
 * - Nights for sale: each short-term unit with a listing that isn't archived, for every
 *   night of the period from the day its first listing went live (or was created, if never
 *   published), less nights the owner closed (owner block, maintenance) and nights under a
 *   lease on a unit that is both (D-082): those aren't for sale to guests.
 * - Nights sold: nights of stays that went ahead or were kept (confirmed, in stay,
 *   completed, no-show) that fall inside the period.
 * - Room revenue: each stay's lodging (after discounts, before fees and taxes) spread
 *   evenly over its nights, so a stay across two months counts in both.
 * - Average nightly rate (ADR) = room revenue ÷ nights sold.
 *   Revenue per available night (RevPAR) = room revenue ÷ nights for sale.
 * - Cash received: stay payments by the day they were received (not voided).
 */
const SOLD = ["confirmed", "in_stay", "completed", "no_show"] as const;

/** Nights [a, b) that fall inside [from, to] (both inclusive dates). */
function overlapNights(a: ISODate, b: ISODate, from: ISODate, to: ISODate) {
  const start = a > from ? a : from;
  const endExcl = b < addDays(to, 1) ? b : addDays(to, 1);
  return start < endExcl ? daysBetweenInclusive(start, endExcl) - 1 : 0;
}

export type StMonthRow = { month: ISODate; forSale: number; sold: number; revenueCents: number; cashCents: number; stays: number };

export async function stReport(ctx: StaffContext, raw: Record<string, string>) {
  authorize(ctx, "st.reports.view");
  const p = reportParams.parse(raw);
  const today = await companyToday(ctx.companyId);
  const range = periodRange(p.period, today, p.from, p.to);
  const propertyId = p.property && canProperty(ctx, p.property) ? p.property : null;
  const prop = propertyId ? { propertyId } : {};
  const sdb = scopedDb(ctx);
  const from = toDb(range.from);
  const toExcl = toDb(addDays(range.to, 1));
  const showMoney = can(ctx, "st.payments.view");

  const [units, blocks, stays, payments, tasks] = await Promise.all([
    sdb.unit.findMany({
      where: { ...prop, kind: { in: ["short_term", "both"] }, deletedAt: null, listings: { some: { status: { not: "archived" } } } },
      select: { id: true, name: true, propertyId: true, property: { select: { name: true } }, listings: { where: { status: { not: "archived" } }, select: { createdAt: true, publishedAt: true } } },
      orderBy: [{ property: { name: "asc" } }, { name: "asc" }],
    }),
    sdb.calendarBlock.findMany({
      where: { ...prop, status: "active", reason: { in: ["owner_block", "maintenance", "lease"] }, startDate: { lt: toExcl }, endDate: { gt: from } },
      select: { unitId: true, startDate: true, endDate: true },
    }),
    sdb.reservation.findMany({
      where: { ...prop, status: { in: [...SOLD] }, checkIn: { lt: toExcl }, checkOut: { gt: from } },
      select: { unitId: true, checkIn: true, checkOut: true, nights: true, lodgingCents: true },
    }),
    showMoney
      ? sdb.stayPayment.findMany({ where: { ...prop, status: "received", receivedOn: { gte: from, lt: toExcl } }, select: { receivedOn: true, amountCents: true, reservation: { select: { unitId: true } } } })
      : [],
    can(ctx, "tasks.view")
      ? sdb.propertyTask.findMany({ where: { ...prop, dueOn: { gte: from, lt: toExcl } }, select: { status: true, dueOn: true, completedAt: true } })
      : [],
  ]);

  // Months covered by the period, each clipped to the period.
  const months: { month: ISODate; from: ISODate; to: ISODate }[] = [];
  for (let m = startOfMonth(range.from); m <= range.to; m = addMonths(m, 1)) {
    months.push({ month: m, from: m < range.from ? range.from : m, to: endOfMonth(m) > range.to ? range.to : endOfMonth(m) });
  }
  const unitIds = new Set(units.map((u) => u.id));
  // A unit is for sale from the day its first listing went live.
  const since = new Map(units.map((u) => [u.id, u.listings.map((l) => (l.publishedAt ?? l.createdAt).toISOString().slice(0, 10)).sort()[0] ?? range.to]));
  const perUnit = new Map(units.map((u) => [u.id, { forSale: 0, sold: 0, revenueCents: 0, cashCents: 0 }]));
  const byMonth: StMonthRow[] = months.map((m) => ({ month: m.month, forSale: 0, sold: 0, revenueCents: 0, cashCents: 0, stays: 0 }));

  months.forEach((m, i) => {
    for (const u of units) {
      const start = since.get(u.id)! > m.from ? since.get(u.id)! : m.from;
      if (start > m.to) continue;
      const closed = blocks.filter((b) => b.unitId === u.id).reduce((n, b) => n + overlapNights(fromDb(b.startDate), fromDb(b.endDate), start, m.to), 0);
      const open = Math.max(0, daysBetweenInclusive(start, m.to) - closed);
      byMonth[i].forSale += open;
      perUnit.get(u.id)!.forSale += open;
    }
    for (const s of stays) {
      if (!unitIds.has(s.unitId)) continue;
      const n = overlapNights(fromDb(s.checkIn), fromDb(s.checkOut), m.from, m.to);
      if (!n) continue;
      const cents = Math.round((s.lodgingCents * n) / s.nights);
      byMonth[i].sold += n;
      byMonth[i].revenueCents += cents;
      if (fromDb(s.checkIn) >= m.from && fromDb(s.checkIn) <= m.to) byMonth[i].stays += 1;
      const pu = perUnit.get(s.unitId)!;
      pu.sold += n;
      pu.revenueCents += cents;
    }
    for (const pay of payments) {
      const d = fromDb(pay.receivedOn);
      if (d < m.from || d > m.to) continue;
      byMonth[i].cashCents += pay.amountCents;
      const pu = perUnit.get(pay.reservation.unitId);
      if (pu) pu.cashCents += pay.amountCents;
    }
  });

  const totals = byMonth.reduce((t, r) => ({ forSale: t.forSale + r.forSale, sold: t.sold + r.sold, revenueCents: t.revenueCents + r.revenueCents, cashCents: t.cashCents + r.cashCents, stays: t.stays + r.stays }), { forSale: 0, sold: 0, revenueCents: 0, cashCents: 0, stays: 0 });

  const done = tasks.filter((t) => t.status === "done");
  const onTime = done.filter((t) => t.completedAt && t.completedAt.toISOString().slice(0, 10) <= addDays(fromDb(t.dueOn), 1)).length;
  const taskHealth = {
    total: tasks.filter((t) => t.status !== "cancelled").length,
    done: done.length,
    onTime,
    overdue: tasks.filter((t) => (t.status === "open" || t.status === "in_progress") && fromDb(t.dueOn) < today).length,
    open: tasks.filter((t) => t.status === "open" || t.status === "in_progress").length,
    cancelled: tasks.filter((t) => t.status === "cancelled").length,
  };

  // Properties with short-term units, for the property buttons (not filtered by the pick).
  const properties = await sdb.property.findMany({
    where: { deletedAt: null, status: { not: "archived" }, units: { some: { kind: { in: ["short_term", "both"] }, deletedAt: null } } },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });

  return {
    properties,
    period: p.period,
    propertyId,
    range,
    showMoney,
    showTasks: can(ctx, "tasks.view"),
    totals,
    months: byMonth,
    units: units.map((u) => ({ id: u.id, name: u.name, property: u.property.name, ...perUnit.get(u.id)! })),
    taskHealth,
  };
}
export type StReport = Awaited<ReturnType<typeof stReport>>;

export const rate = (num: number, den: number) => (den > 0 ? num / den : null);

export function stReportCsv(r: StReport) {
  const esc = (v: string | number) => (typeof v === "number" ? String(v) : /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const money = (c: number) => (c / 100).toFixed(2);
  const pct = (x: number | null) => (x === null ? "" : (x * 100).toFixed(1));
  const lines: (string | number)[][] = [["Month", "Nights for sale", "Nights sold", "Occupancy %", "Room revenue", "Average nightly rate", "Revenue per available night", ...(r.showMoney ? ["Cash received"] : [])]];
  const row = (label: string, x: Omit<StMonthRow, "month">) => [
    label,
    x.forSale,
    x.sold,
    pct(rate(x.sold, x.forSale)),
    money(x.revenueCents),
    x.sold ? money(Math.round(x.revenueCents / x.sold)) : "",
    x.forSale ? money(Math.round(x.revenueCents / x.forSale)) : "",
    ...(r.showMoney ? [money(x.cashCents)] : []),
  ];
  for (const m of r.months) lines.push(row(m.month.slice(0, 7), m));
  lines.push(row("Total", r.totals));
  return lines.map((l) => l.map(esc).join(",")).join("\r\n") + "\r\n";
}
