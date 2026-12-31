import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { authorize } from "@/lib/permissions/authorize";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import { db } from "@/lib/db";
import { holdMail, sendMail } from "@/lib/mail";
import { lateFeeNoticeEmail } from "@/lib/mail/templates";
import { addDays, formatISODate, fromDb, toDb, todayIn, type ISODate } from "@/lib/dates";
import { formatCents, parseDollars } from "@/lib/money";
import type { LateFeeType, Prisma } from "@/generated/prisma/client";
import { companyToday } from "../company";
import { ValidationError } from "../errors";
import { refreshInvoice } from "./invoice-engine";
import { WAIVE_REASON } from "@/lib/late-fee-labels";
import { notifyStaff, notifyTenants } from "../notify-staff";
import { payUrlFor } from "../payment-page";

/**
 * Late fees on long-term rent (D-073). The owner sets a company rule (none, a flat amount, or a
 * percentage of the invoice's rent, after a grace period in days); a lease can override it.
 * Once a day the job adds the fee to each rent invoice still unpaid after the grace period:
 * a late-fee line on that invoice, at most once per invoice (database guard), and emails a
 * notice to everyone on the lease. Rent that was already late when the rule was turned on is
 * never charged. Staff can waive a fee (a credit on the invoice).
 */

export type LateFeeRule = { type: Exclude<LateFeeType, "none">; amount: number; graceDays: number; since: ISODate | null };
type RuleFields = { lateFeeType: LateFeeType | null; lateFeeAmount: number | null; lateFeeGraceDays: number | null; lateFeesSince: Date | null };

/** The rule for a lease: its own if set, else the company's. Null when no fee applies. */
export function ruleFor(company: RuleFields, lease: RuleFields): LateFeeRule | null {
  const src = lease.lateFeeType ? lease : company;
  if (!src.lateFeeType || src.lateFeeType === "none") return null;
  return { type: src.lateFeeType, amount: src.lateFeeAmount ?? 0, graceDays: src.lateFeeGraceDays ?? 0, since: fromDb(src.lateFeesSince) };
}

/** Flat: the amount. Percent: basis points of the invoice's rent lines, rounded to the cent. */
export function feeCents(rule: LateFeeRule, rentCents: number) {
  return rule.type === "flat" ? rule.amount : Math.round((rentCents * rule.amount) / 10_000);
}

/** The first day the fee applies: the day after the grace period ends. */
export const lateFrom = (dueDate: ISODate, graceDays: number) => addDays(dueDate, graceDays + 1);

export function describeRule(rule: LateFeeRule | null) {
  if (!rule) return "No late fee";
  const what = rule.type === "flat" ? formatCents(rule.amount) : `${(rule.amount / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}% of rent`;
  return `${what} if unpaid ${rule.graceDays} ${rule.graceDays === 1 ? "day" : "days"} after the due date`;
}

// ───────────────────────── Settings ─────────────────────────

const ruleInput = z
  .object({
    type: z.enum(["none", "flat", "percent"]),
    amount: z.string().trim().optional().default(""),
    graceDays: z.coerce.number({ message: "Enter a number of days." }).int("Use whole days.").min(0, "Use 0 to 60 days.").max(60, "Use 0 to 60 days."),
  })
  .transform((v, c) => {
    if (v.type === "none") return { type: "none" as const, amount: 0, graceDays: v.graceDays };
    if (v.type === "flat") {
      const cents = parseDollars(v.amount);
      if (cents === null || cents <= 0 || cents > 1_000_000) {
        c.addIssue({ code: "custom", path: ["amount"], message: "Enter an amount from $0.01 to $10,000." });
        return z.NEVER;
      }
      return { type: "flat" as const, amount: cents, graceDays: v.graceDays };
    }
    const pct = Number(v.amount.replace(/[%\s]/g, ""));
    if (!v.amount || !Number.isFinite(pct) || pct <= 0 || pct > 100 || Math.round(pct * 100) !== pct * 100) {
      c.addIssue({ code: "custom", path: ["amount"], message: "Enter a percentage from 0.01 to 100." });
      return z.NEVER;
    }
    return { type: "percent" as const, amount: Math.round(pct * 100), graceDays: v.graceDays };
  });
export const lateFeeSettingsInput = ruleInput;

const asForm = (t: LateFeeType | null, amount: number | null, grace: number | null) => ({
  type: t ?? "none",
  amount: t === "flat" ? (amount! / 100).toFixed(2) : t === "percent" ? String(amount! / 100) : "",
  graceDays: grace ?? 5,
});

export async function getLateFeeSettings(ctx: StaffContext) {
  const c = await db.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select: { lateFeeType: true, lateFeeAmount: true, lateFeeGraceDays: true, lateFeesSince: true } });
  return { ...asForm(c.lateFeeType, c.lateFeeAmount, c.lateFeeGraceDays), summary: describeRule(ruleFor(c, { lateFeeType: null, lateFeeAmount: null, lateFeeGraceDays: null, lateFeesSince: null })) };
}
export type LateFeeSettingsView = Awaited<ReturnType<typeof getLateFeeSettings>>;

export async function updateLateFeeSettings(ctx: StaffContext, input: z.input<typeof ruleInput>, ip?: string) {
  authorize(ctx, "settings.manage");
  const d = ruleInput.parse(input);
  const today = await companyToday(ctx.companyId);
  const before = await db.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select: { lateFeeType: true } });
  await db.company.update({
    where: { id: ctx.companyId },
    data: {
      lateFeeType: d.type,
      lateFeeAmount: d.amount,
      lateFeeGraceDays: d.graceDays,
      // Turning fees on starts the clock today, so rent that is already late isn't charged.
      ...(before.lateFeeType === "none" && d.type !== "none" ? { lateFeesSince: toDb(today) } : {}),
    },
  });
  await audit({ action: "settings.late_fees", actorId: ctx.userId, companyId: ctx.companyId, targetType: "company", targetId: ctx.companyId, meta: d, ip });
}

/** A lease's own rule: "default" follows the company; "none" turns fees off for this lease. */
export type LeaseLateFeeInput = { type: "default" } | z.input<typeof ruleInput>;
const parseLeaseRule = (input: LeaseLateFeeInput) => (input && (input as { type?: string }).type === "default" ? ({ type: "default" } as const) : ruleInput.parse(input));

export async function getLeaseLateFee(ctx: StaffContext, leaseId: string) {
  const lease = await scopedDb(ctx).lease.findFirst({ where: { id: leaseId }, select: { lateFeeType: true, lateFeeAmount: true, lateFeeGraceDays: true, lateFeesSince: true } });
  if (!lease) throw new NotFoundError();
  const c = await db.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select: { lateFeeType: true, lateFeeAmount: true, lateFeeGraceDays: true, lateFeesSince: true } });
  return {
    form: lease.lateFeeType ? asForm(lease.lateFeeType, lease.lateFeeAmount, lease.lateFeeGraceDays) : { ...asForm(c.lateFeeType, c.lateFeeAmount, c.lateFeeGraceDays), type: "default" as const },
    usesDefault: !lease.lateFeeType,
    summary: describeRule(ruleFor(c, lease)),
    companySummary: describeRule(ruleFor(c, { lateFeeType: null, lateFeeAmount: null, lateFeeGraceDays: null, lateFeesSince: null })),
  };
}
export type LeaseLateFeeView = Awaited<ReturnType<typeof getLeaseLateFee>>;

export async function setLeaseLateFee(ctx: StaffContext, leaseId: string, input: LeaseLateFeeInput, ip?: string) {
  const d = parseLeaseRule(input);
  const sdb = scopedDb(ctx);
  const lease = await sdb.lease.findFirst({ where: { id: leaseId }, select: { propertyId: true, lateFeeType: true, status: true } });
  if (!lease) throw new NotFoundError();
  authorize(ctx, "leases.update", { propertyId: lease.propertyId });
  if (lease.status !== "active") throw new ValidationError("Only an active lease's late fee can change.");
  const today = await companyToday(ctx.companyId);
  const data =
    d.type === "default"
      ? { lateFeeType: null, lateFeeAmount: null, lateFeeGraceDays: null, lateFeesSince: null }
      : d.type === "none"
        ? { lateFeeType: "none" as const, lateFeeAmount: null, lateFeeGraceDays: null, lateFeesSince: null }
        : { lateFeeType: d.type, lateFeeAmount: d.amount, lateFeeGraceDays: d.graceDays, lateFeesSince: toDb(today) };
  await sdb.lease.update({ where: { id: leaseId }, data });
  await audit({ action: "leases.late_fee", actorId: ctx.userId, companyId: ctx.companyId, targetType: "lease", targetId: leaseId, propertyId: lease.propertyId, meta: d, ip });
}

/** Renewals and unit moves keep the lease's own rule. */
export const carryLateFee = (l: RuleFields) => ({ lateFeeType: l.lateFeeType, lateFeeAmount: l.lateFeeAmount, lateFeeGraceDays: l.lateFeeGraceDays, lateFeesSince: l.lateFeesSince });

// ───────────────────────── Daily job ─────────────────────────

/** Fees and notices go out from 8 a.m. company time, with the rent reminders. */
const NOTICE_HOUR = 8;
const localHour = (timeZone: string, now: Date) => Number(new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hourCycle: "h23" }).format(now));
const RULE_SELECT = { lateFeeType: true, lateFeeAmount: true, lateFeeGraceDays: true, lateFeesSince: true } as const;

export async function chargeLateFees(now = new Date()) {
  const companies = await db.company.findMany({ select: { id: true, name: true, phone: true, email: true, timeZone: true, reviewReminders: true, ...RULE_SELECT } });
  let charged = 0;
  let notices = 0;
  let noEmail = 0;
  for (const c of companies) {
    if (localHour(c.timeZone, now) < NOTICE_HOUR) continue;
    const today = todayIn(c.timeZone, now);
    const invoices = await db.invoice.findMany({
      where: {
        companyId: c.id,
        kind: "rent",
        status: { in: ["pending", "partial"] },
        lateFeeOn: null,
        dueDate: { lt: toDb(today) },
        lease: { status: { in: ["active", "expired", "terminated"] }, OR: [{ lateFeeType: { notIn: ["none"] } }, { lateFeeType: null }] },
      },
      select: {
        id: true,
        number: true,
        leaseId: true,
        propertyId: true,
        dueDate: true,
        totalCents: true,
        paidCents: true,
        paymentLinkUrl: true,
        lines: { where: { kind: "rent" }, select: { amountCents: true } },
        lease: {
          select: {
            ...RULE_SELECT,
            unit: { select: { name: true } },
            property: { select: { name: true } },
            tenants: { orderBy: { isPrimary: "desc" }, select: { tenantId: true, tenant: { select: { firstName: true, lastName: true, email: true } } } },
          },
        },
      },
    });
    for (const inv of invoices) {
      const rule = ruleFor(c, inv.lease);
      if (!rule || inv.totalCents - inv.paidCents <= 0) continue;
      const due = fromDb(inv.dueDate)!;
      const from = lateFrom(due, rule.graceDays);
      if (today < from) continue;
      if (rule.since && from < rule.since) continue; // already late before the rule was turned on
      const fee = feeCents(rule, inv.lines.reduce((n, l) => n + l.amountCents, 0));
      if (fee <= 0) continue;
      const added = await db.$transaction(async (tx) => {
        const claimed = await tx.invoice.updateMany({ where: { id: inv.id, lateFeeOn: null, status: { in: ["pending", "partial"] } }, data: { lateFeeOn: toDb(today) } });
        if (claimed.count !== 1) return false;
        const position = await tx.invoiceLine.count({ where: { invoiceId: inv.id } });
        await tx.invoiceLine.create({ data: { invoiceId: inv.id, kind: "late_fee", description: `Late fee: unpaid ${rule.graceDays} ${rule.graceDays === 1 ? "day" : "days"} after ${formatISODate(due)}`, amountCents: fee, position } });
        await refreshInvoice(tx as unknown as Prisma.TransactionClient, inv.id);
        await audit({ action: "invoices.late_fee", companyId: c.id, targetType: "invoice", targetId: inv.id, propertyId: inv.propertyId, meta: { number: inv.number, feeCents: fee, rule } }, tx);
        return true;
      });
      if (!added) continue;
      charged++;
      const balance = formatCents(inv.totalCents + fee - inv.paidCents);
      const place = `${inv.lease.unit.name}, ${inv.lease.property.name}`;
      const names = inv.lease.tenants.map((t) => `${t.tenant.firstName} ${t.tenant.lastName}`).join(", ");
      await notifyStaff({
        companyId: c.id,
        propertyId: inv.propertyId,
        kind: "late_fee_charged",
        subject: `Late fee charged: ${formatCents(fee)} on ${inv.number} (${place})`,
        lines: [`Rent on ${inv.number} for ${place} was due ${formatISODate(due)} and is still unpaid, so a late fee of ${formatCents(fee)} was added. ${names ? `Tenant: ${names}. ` : ""}Now due: ${balance}.`],
        path: `/lt/leases/${inv.leaseId}/invoices/${inv.id}`,
        action: "Open the invoice",
        dedupeKey: `late_fee_charged:${inv.id}`,
      });
      for (const t of inv.lease.tenants) {
        if (!t.tenant.email) {
          noEmail++;
          // D-084: no address, so the portal is the only place they hear about it.
          await notifyTenants({
            companyId: c.id,
            propertyId: inv.propertyId,
            tenantIds: [t.tenantId],
            kind: "late_fee",
            subject: `Late fee added: ${formatCents(fee)} on invoice ${inv.number}`,
            lines: [`Rent for ${place} was due on ${formatISODate(due)} and we haven't received it yet. A late fee of ${formatCents(fee)} has been added under your lease. Amount now due: ${balance}.`],
            path: "/portal/billing",
            action: "See your billing",
            dedupeKey: `late_fee:${inv.id}`,
            email: false,
          });
          continue;
        }
        const mail = lateFeeNoticeEmail({
          to: t.tenant.email,
          firstName: t.tenant.firstName,
          companyName: c.name,
          companyPhone: c.phone,
          companyEmail: c.email,
          invoiceNumber: inv.number,
          place: `${inv.lease.unit.name}, ${inv.lease.property.name}`,
          dueDate: formatISODate(due),
          fee: formatCents(fee),
          balance,
          payUrl: await payUrlFor(c.id, inv.paymentLinkUrl, { ref: inv.number }),
        });
        const key = `${inv.id}:late_fee:${t.tenantId}`;
        const claimed = await db.$executeRaw`
          INSERT INTO "ReminderLog" ("id", "leaseId", "invoiceId", "type", "dedupeKey", "toEmail")
          VALUES (gen_random_uuid()::text, ${inv.leaseId}, ${inv.id}, 'late_fee'::"ReminderType", ${key}, ${mail.to})
          ON CONFLICT ("dedupeKey") DO NOTHING`;
        if (claimed === 0) continue;
        const copy = { tenantId: t.tenantId, href: "/portal/billing" };
        if (c.reviewReminders) await holdMail(mail, c.id, key, copy);
        else if (await sendMail(mail, { companyId: c.id, copy, reminderKey: key })) await db.reminderLog.update({ where: { dedupeKey: key }, data: { delivered: true } });
        notices++;
      }
    }
  }
  return { charged, notices, tenantsWithoutEmail: noEmail };
}

// ───────────────────────── Waive ─────────────────────────

export { WAIVE_REASON };

/** Take the automatic late fee back off an invoice (a credit, so the record stays). */
export async function waiveLateFee(ctx: StaffContext, invoiceId: string, ip?: string) {
  const sdb = scopedDb(ctx);
  const inv = await sdb.invoice.findFirst({
    where: { id: invoiceId },
    select: { propertyId: true, status: true, number: true, totalCents: true, paidCents: true, lines: { where: { kind: "late_fee" }, select: { amountCents: true } }, adjustments: { select: { reason: true } } },
  });
  if (!inv) throw new NotFoundError();
  authorize(ctx, "invoices.adjust", { propertyId: inv.propertyId });
  const fee = inv.lines.reduce((n, l) => n + l.amountCents, 0);
  if (!fee) throw new ValidationError("This invoice has no late fee.");
  if (inv.adjustments.some((a) => a.reason === WAIVE_REASON)) throw new ValidationError("The late fee is already waived.");
  if (inv.status === "void") throw new ValidationError("A void invoice cannot be changed.");
  if (inv.totalCents - fee < inv.paidCents) throw new ValidationError("More than the rent has already been paid on this invoice; record a refund instead.");
  await sdb.$transaction(async (tx) => {
    await tx.invoice.update({ where: { id: invoiceId }, data: { totalCents: { decrement: fee }, adjustments: { create: { amountCents: -fee, reason: WAIVE_REASON, createdById: ctx.userId } } } });
    await refreshInvoice(tx as unknown as Prisma.TransactionClient, invoiceId);
  });
  await audit({ action: "invoices.waive_late_fee", actorId: ctx.userId, companyId: ctx.companyId, targetType: "invoice", targetId: invoiceId, propertyId: inv.propertyId, meta: { number: inv.number, feeCents: fee }, ip });
}
