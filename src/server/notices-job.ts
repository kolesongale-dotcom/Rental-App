import "server-only";
import { db } from "@/lib/db";
import { addDays, formatISODate, formatRange, fromDb, toDb, todayIn, type ISODate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { deliverStaffNotice, notifyStaff, notifyTenants, staffAudience } from "./notify-staff";

/**
 * Scheduled notices (D-084), run hourly. Each event has a key, so running again (or on two
 * runners) never repeats a notice. Look-back windows keep the first run from announcing
 * everything that was ever late.
 */

const localHour = (timeZone: string, now: Date) => Number(new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hourCycle: "h23" }).format(now));
const weekday = (d: ISODate) => new Date(`${d}T12:00:00Z`).getUTCDay(); // 0 Sunday … 3 Wednesday
const daysUntil = (from: ISODate, to: ISODate) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const name = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;

/** The weekly report goes out on Wednesdays from 7 a.m. company time, for the next 7 days. */
export const WEEKLY_DAY = 3;
export const WEEKLY_HOUR = 7;
const LOOK_BACK_DAYS = 14;

export async function runNoticeJob(now = new Date()) {
  const companies = await db.company.findMany({ select: { id: true, timeZone: true } });
  const out = { rentOverdue: 0, leaseEnding: 0, leaseRenewal: 0, holdReleasing: 0, depositToSettle: 0, agreementUnsigned: 0, outboxWaiting: 0, weekly: 0 };
  for (const c of companies) {
    const today = todayIn(c.timeZone, now);
    const hour = localHour(c.timeZone, now);
    out.rentOverdue += await rentOverdue(c.id, today);
    const ending = await leasesEnding(c.id, today);
    out.leaseEnding += ending.staff;
    out.leaseRenewal += ending.tenants;
    out.holdReleasing += await holdsReleasing(c.id, now);
    out.depositToSettle += await depositsToSettle(c.id, today);
    out.agreementUnsigned += await agreementsUnsigned(c.id, today);
    if (hour >= 9) out.outboxWaiting += await outboxWaiting(c.id, today);
    if (weekday(today) === WEEKLY_DAY && hour >= WEEKLY_HOUR) out.weekly += await weeklyMoves(c.id, today);
  }
  return out;
}

// ───────────────────────── Long-term ─────────────────────────

/** Rent still unpaid the day after it was due. */
async function rentOverdue(companyId: string, today: ISODate) {
  const invoices = await db.invoice.findMany({
    where: { companyId, kind: "rent", status: { in: ["pending", "partial"] }, dueDate: { lt: toDb(today), gte: toDb(addDays(today, -LOOK_BACK_DAYS)) } },
    select: { id: true, number: true, leaseId: true, propertyId: true, dueDate: true, totalCents: true, paidCents: true, lease: { select: { unit: { select: { name: true } }, property: { select: { name: true } }, primaryTenant: { select: { firstName: true, lastName: true } } } } },
    take: 500,
  });
  let n = 0;
  for (const inv of invoices) {
    const place = `${inv.lease.unit.name}, ${inv.lease.property.name}`;
    n += await notifyStaff({
      companyId,
      propertyId: inv.propertyId,
      kind: "rent_overdue",
      subject: `Late rent: ${name(inv.lease.primaryTenant)}, ${formatCents(inv.totalCents - inv.paidCents)} (${place})`,
      lines: [`${inv.number} for ${place} was due ${formatISODate(fromDb(inv.dueDate))} and ${formatCents(inv.totalCents - inv.paidCents)} is still unpaid.`],
      path: `/lt/leases/${inv.leaseId}/invoices/${inv.id}`,
      action: "Open the invoice",
      dedupeKey: `rent_overdue:${inv.id}`,
    });
  }
  return n;
}

/** 60 and 30 days before a lease ends (staff), the renewal heads-up (tenants), and the day one goes month-to-month. */
async function leasesEnding(companyId: string, today: ISODate) {
  const leases = await db.lease.findMany({
    where: { companyId, status: "active", nextLease: { is: null }, endDate: { not: null, gte: toDb(addDays(today, -LOOK_BACK_DAYS)), lte: toDb(addDays(today, 60)) } },
    select: { id: true, reference: true, propertyId: true, endDate: true, continuesMonthToMonth: true, unit: { select: { name: true } }, property: { select: { name: true } }, primaryTenant: { select: { firstName: true, lastName: true } }, tenants: { select: { tenantId: true } } },
    take: 500,
  });
  let staff = 0;
  let tenants = 0;
  for (const l of leases) {
    const end = fromDb(l.endDate)!;
    const left = daysUntil(today, end);
    const place = `${l.unit.name}, ${l.property.name}`;
    const after = l.continuesMonthToMonth ? "After that it continues month-to-month unless you end or renew it." : "It isn't set to continue month-to-month, so it ends then unless you renew it.";
    if (left < 0) {
      if (!l.continuesMonthToMonth) continue;
      staff += await notifyStaff({
        companyId,
        propertyId: l.propertyId,
        kind: "lease_ending",
        subject: `Now month-to-month: ${name(l.primaryTenant)} (${place})`,
        lines: [`Lease ${l.reference} for ${place} passed its end date, ${formatISODate(end)}, and now continues month-to-month.`],
        path: `/lt/leases/${l.id}`,
        action: "Open the lease",
        dedupeKey: `lease_rolled:${l.id}`,
      });
      continue;
    }
    const mark = left > 30 ? 60 : 30;
    staff += await notifyStaff({
      companyId,
      propertyId: l.propertyId,
      kind: "lease_ending",
      subject: `Lease ends in ${left} ${left === 1 ? "day" : "days"}: ${name(l.primaryTenant)} (${place})`,
      lines: [`Lease ${l.reference} for ${place} ends ${formatISODate(end)}. ${after}`],
      path: `/lt/leases/${l.id}`,
      action: "Open the lease",
      dedupeKey: `lease_ending:${l.id}:${mark}`,
    });
    tenants += await notifyTenants({
      companyId,
      propertyId: l.propertyId,
      tenantIds: l.tenants.map((t) => t.tenantId),
      kind: "lease_renewal",
      subject: `Your lease ends ${formatISODate(end)}`,
      lines: [
        `Your lease for ${place} ends on ${formatISODate(end)}.`,
        l.continuesMonthToMonth ? "After that it continues month-to-month. If you'd like to renew for a longer term, or plan to move out, please let us know." : "If you'd like to renew, or plan to move out, please let us know soon.",
      ],
      path: "/portal/lease",
      action: "See your lease",
      dedupeKey: `lease_renewal:${l.id}`,
    });
  }
  return { staff, tenants };
}

// ───────────────────────── Short-term ─────────────────────────

/** A day before an unpaid stay is released, so there's time to keep the hold. */
async function holdsReleasing(companyId: string, now: Date) {
  const stays = await db.reservation.findMany({
    where: { companyId, status: "confirmed", paidCents: 0, releaseUnpaidAt: { gt: now, lte: new Date(now.getTime() + 24 * 3_600_000) } },
    select: { id: true, propertyId: true, confirmationCode: true, checkIn: true, checkOut: true, totalCents: true, releaseUnpaidAt: true, guest: { select: { firstName: true, lastName: true } }, listing: { select: { title: true } } },
  });
  let n = 0;
  for (const r of stays) {
    const at = r.releaseUnpaidAt!.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    n += await notifyStaff({
      companyId,
      propertyId: r.propertyId,
      kind: "hold_releasing",
      subject: `Unpaid stay releases ${at}: ${r.listing.title}`,
      lines: [`${name(r.guest)}'s stay ${r.confirmationCode} (${formatRange(fromDb(r.checkIn), fromDb(r.checkOut))}) has nothing paid of ${formatCents(r.totalCents)}. It will be cancelled automatically at ${at} unless a payment is recorded or you keep the hold.`],
      path: `/st/reservations/${r.id}`,
      action: "Open the reservation",
      dedupeKey: `hold_releasing:${r.id}`,
    });
  }
  return n;
}

/** A received deposit once the guest has checked out. */
async function depositsToSettle(companyId: string, today: ISODate) {
  const deposits = await db.securityDeposit.findMany({
    where: { companyId, status: "received", reservation: { status: { in: ["completed", "in_stay", "confirmed"] }, checkOut: { lte: toDb(today), gte: toDb(addDays(today, -LOOK_BACK_DAYS)) } } },
    select: { id: true, propertyId: true, amountCents: true, reservation: { select: { id: true, confirmationCode: true, checkOut: true, guest: { select: { firstName: true, lastName: true } }, listing: { select: { title: true } } } } },
  });
  let n = 0;
  for (const d of deposits) {
    const r = d.reservation;
    n += await notifyStaff({
      companyId,
      propertyId: d.propertyId,
      kind: "deposit_to_settle",
      subject: `Deposit to settle: ${formatCents(d.amountCents)}, ${name(r.guest)}`,
      lines: [`${name(r.guest)} checked out of ${r.listing.title} on ${formatISODate(fromDb(r.checkOut))} (${r.confirmationCode}). Return the ${formatCents(d.amountCents)} deposit, or record what you kept and why.`],
      path: `/st/reservations/${r.id}`,
      action: "Settle the deposit",
      dedupeKey: `deposit_to_settle:${d.id}`,
    });
  }
  return n;
}

/** The rental agreement still isn't signed 3 days before check-in. */
async function agreementsUnsigned(companyId: string, today: ISODate) {
  const stays = await db.reservation.findMany({
    where: { companyId, status: "confirmed", checkIn: { gte: toDb(today), lte: toDb(addDays(today, 3)) }, agreements: { some: { status: "pending" } } },
    select: { id: true, propertyId: true, confirmationCode: true, checkIn: true, guest: { select: { firstName: true, lastName: true } }, listing: { select: { title: true } } },
  });
  let n = 0;
  for (const r of stays) {
    n += await notifyStaff({
      companyId,
      propertyId: r.propertyId,
      kind: "agreement_status",
      subject: `Agreement not signed: ${name(r.guest)}, arrives ${formatISODate(fromDb(r.checkIn))}`,
      lines: [`${name(r.guest)} (${r.confirmationCode}, ${r.listing.title}) hasn't signed the rental agreement yet, and checks in ${formatISODate(fromDb(r.checkIn))}. You may want to remind them.`],
      path: `/st/reservations/${r.id}`,
      action: "Open the reservation",
      dedupeKey: `agreement_unsigned:${r.id}`,
    });
  }
  return n;
}

// ───────────────────────── Company ─────────────────────────

/** Once a day while emails wait in the Outbox for review. */
async function outboxWaiting(companyId: string, today: ISODate) {
  const held = await db.outboundEmail.count({ where: { companyId, status: "held" } });
  if (!held) return 0;
  return notifyStaff({
    companyId,
    propertyId: null,
    kind: "outbox_waiting",
    subject: `${held} ${held === 1 ? "email is" : "emails are"} waiting for your review`,
    lines: [`Rent reminders and late-fee notices are held for review. ${held === 1 ? "It goes" : "They go"} out once you send ${held === 1 ? "it" : "them"} from Admin → Email.`],
    path: "/admin/email",
    action: "Open the Outbox",
    dedupeKey: `outbox_waiting:${companyId}:${today}`,
  });
}

/**
 * Wednesday's report (D-084): guest check-ins and check-outs, and tenant move-ins and
 * move-outs, for the next 7 days. Each person sees only the properties and modules they can.
 */
export async function weeklyMoves(companyId: string, today: ISODate) {
  const end = addDays(today, 7);
  const window = { gte: toDb(today), lt: toDb(end) };
  const [arrivals, departures, moveIns, moveOuts] = await Promise.all([
    db.reservation.findMany({ where: { companyId, status: { in: ["confirmed", "in_stay"] }, checkIn: window }, select: { propertyId: true, checkIn: true, nights: true, guest: { select: { firstName: true, lastName: true } }, listing: { select: { title: true } } }, orderBy: { checkIn: "asc" } }),
    db.reservation.findMany({ where: { companyId, status: { in: ["confirmed", "in_stay"] }, checkOut: window }, select: { propertyId: true, checkOut: true, guest: { select: { firstName: true, lastName: true } }, listing: { select: { title: true } } }, orderBy: { checkOut: "asc" } }),
    db.lease.findMany({ where: { companyId, status: "active", startDate: window }, select: { propertyId: true, startDate: true, unit: { select: { name: true } }, property: { select: { name: true } }, primaryTenant: { select: { firstName: true, lastName: true } } }, orderBy: { startDate: "asc" } }),
    db.lease.findMany({
      where: { companyId, OR: [{ terminationDate: window }, { status: "active", terminationDate: null, continuesMonthToMonth: false, nextLease: { is: null }, endDate: window }] },
      select: { propertyId: true, endDate: true, terminationDate: true, unit: { select: { name: true } }, property: { select: { name: true } }, primaryTenant: { select: { firstName: true, lastName: true } } },
    }),
  ]);
  const day = (d: Date) => new Date(`${fromDb(d)}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
  const people = await staffAudience(companyId, "weekly_moves");
  const range = `${formatISODate(today)} – ${formatISODate(addDays(end, -1))}`;
  let n = 0;
  for (const u of people) {
    const st = u.has("reservations.view");
    const lt = u.has("leases.view");
    const sections: [string, string[]][] = [
      ["Guest check-ins", st ? arrivals.filter((r) => u.canSee(r.propertyId)).map((r) => `${day(r.checkIn)}: ${name(r.guest)}, ${r.listing.title} (${r.nights} ${r.nights === 1 ? "night" : "nights"})`) : []],
      ["Guest check-outs", st ? departures.filter((r) => u.canSee(r.propertyId)).map((r) => `${day(r.checkOut)}: ${name(r.guest)}, ${r.listing.title}`) : []],
      ["Tenant move-ins", lt ? moveIns.filter((l) => u.canSee(l.propertyId)).map((l) => `${day(l.startDate)}: ${name(l.primaryTenant)}, ${l.unit.name}, ${l.property.name}`) : []],
      ["Tenant move-outs", lt ? moveOuts.filter((l) => u.canSee(l.propertyId)).map((l) => `${day((l.terminationDate ?? l.endDate)!)}: ${name(l.primaryTenant)}, ${l.unit.name}, ${l.property.name}`) : []],
    ];
    const filled = sections.filter(([, rows]) => rows.length);
    const count = filled.reduce((a, [, rows]) => a + rows.length, 0);
    const ok = await deliverStaffNotice(u, {
      companyId,
      propertyId: null,
      kind: "weekly_moves",
      subject: count ? `This week: ${count} ${count === 1 ? "arrival or departure" : "arrivals and departures"} (${range})` : `This week: no arrivals or departures (${range})`,
      lines: filled.length ? filled.map(([title, rows]) => `${title}:\n${rows.join("\n")}`) : ["Nothing is scheduled for the next 7 days."],
      path: st ? "/st/calendar" : "/lt/leases",
      action: st ? "Open the calendar" : "Open leases",
      dedupeKey: `weekly_moves:${companyId}:${today}`,
    });
    if (ok) n++;
  }
  return n;
}
