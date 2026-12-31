import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { authorize } from "@/lib/permissions/authorize";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import { db } from "@/lib/db";
import { holdMail, reallySent, sendMail } from "@/lib/mail";
import { rentReminderEmail, type RentReminderKind } from "@/lib/mail/templates";
import { addDays, formatISODate, formatRange, fromDb, toDb, todayIn } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { reminderFor } from "@/lib/payments/allocate";
import type { ReminderType } from "@/generated/prisma/client";
import { companyToday } from "../company";
import { ValidationError } from "../errors";
import { fullName } from "./tenants";
import { hasPaymentPage, paymentPageUrl } from "../payment-page";

/**
 * Rent reminders by email (adapted from OpenKOS SendRentReminders /
 * PaymentReminderScheduler, Apache-2.0; WhatsApp replaced by email, brief §25).
 * The daily job emails everyone on the lease (primary tenant and co-tenants, D-075) N days before the due date, on the
 * due date and on each listed day after it. A ReminderLog row with a unique
 * key is written before sending, so a second run (or a second runner) never
 * sends the same reminder twice.
 */

const invoiceInclude = {
  lease: {
    select: {
      id: true,
      status: true,
      unit: { select: { name: true } },
      property: { select: { name: true } },
      tenants: { orderBy: { isPrimary: "desc" }, select: { tenantId: true, isPrimary: true, tenant: { select: { firstName: true, lastName: true, email: true } } } },
    },
  },
} as const;

type Company = { id: string; name: string; phone: string | null; email: string | null; reviewReminders?: boolean; payPage?: boolean };
type InvoiceForReminder = {
  id: string;
  number: string;
  leaseId: string;
  periodStart: Date | null;
  periodEnd: Date | null;
  dueDate: Date;
  totalCents: number;
  paidCents: number;
  paymentLinkUrl: string | null;
  lease: {
    unit: { name: string };
    property: { name: string };
    tenants: { tenantId: string; isPrimary: boolean; tenant: { firstName: string; lastName: string; email: string | null } }[];
  };
};

/** One email per person on the lease with an address; the primary tenant's log key has no suffix (as before D-075). */
function messages(company: Company, inv: InvoiceForReminder, kind: RentReminderKind) {
  return inv.lease.tenants.flatMap((t) => {
    const m = message(company, inv, kind, t.tenant);
    return m ? [{ mail: m, suffix: t.isPrimary ? "" : `:${t.tenantId}`, tenantId: t.tenantId }] : [];
  });
}

function message(company: Company, inv: InvoiceForReminder, kind: RentReminderKind, tenant: { firstName: string; email: string | null }) {
  if (!tenant.email) return null;
  const ps = fromDb(inv.periodStart);
  const pe = fromDb(inv.periodEnd);
  return rentReminderEmail({
    to: tenant.email,
    firstName: tenant.firstName,
    companyName: company.name,
    companyPhone: company.phone,
    companyEmail: company.email,
    kind,
    invoiceNumber: inv.number,
    place: `${inv.lease.unit.name}, ${inv.lease.property.name}`,
    period: ps && pe ? formatRange(ps, pe) : null,
    balance: formatCents(inv.totalCents - inv.paidCents),
    dueDate: formatISODate(fromDb(inv.dueDate)),
    // D-086: the invoice's own link, else the shared Payment page.
    payUrl: inv.paymentLinkUrl ?? (company.payPage ? paymentPageUrl({ ref: inv.number, amountCents: inv.totalCents - inv.paidCents }) : null),
  });
}

/** Claim the reminder (unique key) and send it. Returns false if it was already sent. */
async function claimAndSend(
  inv: InvoiceForReminder,
  type: ReminderType,
  dedupeKey: string,
  mail: NonNullable<ReturnType<typeof message>>,
  sentById: string | null,
  company: { id: string; hold: boolean },
  tenantId?: string,
) {
  // D-084: once it goes out, the tenant also sees it in the portal.
  const copy = tenantId ? { tenantId, href: "/portal/billing" } : undefined;
  const claimed = await db.$executeRaw`
    INSERT INTO "ReminderLog" ("id", "leaseId", "invoiceId", "type", "dedupeKey", "toEmail", "sentById")
    VALUES (gen_random_uuid()::text, ${inv.leaseId}, ${inv.id}, ${type}::"ReminderType", ${dedupeKey}, ${mail.to}, ${sentById})
    ON CONFLICT ("dedupeKey") DO NOTHING`;
  if (claimed === 0) return { sent: false as const };
  if (company.hold) {
    await holdMail(mail, company.id, dedupeKey, copy);
    return { sent: true as const, delivered: true, held: true };
  }
  const delivered = await sendMail(mail, { companyId: company.id, copy, reminderKey: dedupeKey });
  if (delivered) await db.reminderLog.update({ where: { dedupeKey }, data: { delivered: true } });
  return { sent: true as const, delivered };
}

/** Reminders go out from 8 a.m. company time, not just after midnight. */
export const REMINDER_HOUR = 8;
const localHour = (timeZone: string, now: Date) =>
  Number(new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hourCycle: "h23" }).format(now));

/** Daily job (runs hourly): send the reminders due today for every company that turned them on. */
export async function sendDueReminders(now = new Date()) {
  const companies = await db.company.findMany({
    where: { remindersEnabled: true },
    select: { id: true, name: true, phone: true, email: true, timeZone: true, reminderDaysBefore: true, reminderOverdueDays: true, reviewReminders: true },
  });
  let sent = 0;
  let failed = 0;
  let noEmail = 0;
  let held = 0;
  for (const company of companies) {
    if (localHour(company.timeZone, now) < REMINDER_HOUR) continue;
    const c = { ...company, payPage: await hasPaymentPage(company.id) };
    const today = todayIn(c.timeZone, now);
    const settings = { daysBefore: c.reminderDaysBefore, overdueDays: c.reminderOverdueDays };
    const oldest = addDays(today, -Math.max(0, ...settings.overdueDays));
    const invoices = await db.invoice.findMany({
      where: {
        companyId: c.id,
        status: { in: ["pending", "partial"] },
        lease: { status: { in: ["active", "expired"] } },
        dueDate: { gte: toDb(oldest), lte: toDb(addDays(today, settings.daysBefore)) },
      },
      include: invoiceInclude,
    });
    for (const inv of invoices) {
      const kind = reminderFor(fromDb(inv.dueDate), today, settings);
      if (!kind || inv.totalCents - inv.paidCents <= 0) continue;
      const mails = messages(c, inv, kind.type);
      if (!mails.length) {
        noEmail++;
        continue;
      }
      for (const { mail, suffix, tenantId } of mails) {
        const r = await claimAndSend(inv, kind.type, `${inv.id}:${kind.type}:${kind.days}${suffix}`, mail, null, { id: c.id, hold: c.reviewReminders }, tenantId);
        if (r.sent && "held" in r) held++;
        else if (r.sent) {
          sent++;
          if (!r.delivered) failed++;
        }
      }
    }
  }
  return { companies: companies.length, sent, held, failed, tenantsWithoutEmail: noEmail };
}

/** "Send Reminder" on an invoice: at most once a day per invoice. */
export async function sendInvoiceReminder(ctx: StaffContext, invoiceId: string, ip?: string) {
  const inv = await scopedDb(ctx).invoice.findFirst({ where: { id: invoiceId }, include: invoiceInclude });
  if (!inv) throw new NotFoundError();
  authorize(ctx, "reminders.send", { propertyId: inv.propertyId });
  if (!["pending", "partial"].includes(inv.status) || inv.totalCents - inv.paidCents <= 0) {
    throw new ValidationError("This invoice has nothing left to pay.");
  }
  const company = { ...(await db.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select: { id: true, name: true, phone: true, email: true } })), payPage: await hasPaymentPage(ctx.companyId) };
  const today = await companyToday(ctx.companyId);
  const due = fromDb(inv.dueDate);
  const kind: RentReminderKind = due > today ? "upcoming" : due === today ? "due_today" : "overdue";
  const mails = messages(company, inv, kind);
  if (!mails.length) {
    const only = inv.lease.tenants.length === 1 ? inv.lease.tenants[0] : null;
    throw new ValidationError(only ? `${fullName(only.tenant)} has no email address. Add one on their tenant page.` : "No one on this lease has an email address. Add one on a tenant page.");
  }
  const results = [];
  for (const { mail, suffix, tenantId } of mails) results.push({ to: mail.to, ...(await claimAndSend(inv, "manual", `${inv.id}:manual:${today}${suffix}`, mail, ctx.userId, { id: ctx.companyId, hold: false }, tenantId)) });
  const r = { sent: results.some((x) => x.sent), delivered: results.filter((x) => x.sent).every((x) => x.delivered) };
  if (!r.sent) throw new ValidationError("A reminder for this invoice was already sent today.");
  await audit({
    action: "reminders.send",
    actorId: ctx.userId,
    companyId: ctx.companyId,
    targetType: "invoice",
    targetId: invoiceId,
    propertyId: inv.propertyId,
    meta: { number: inv.number, kind, delivered: r.delivered },
    ip,
  });
  const went = results.filter((x) => x.sent && reallySent(!!x.delivered)).map((x) => x.to);
  const failed = results.filter((x) => x.sent && !x.delivered).map((x) => x.to);
  return { to: went.join(", "), failed: failed.join(", ") };
}

/** Reminder history for an invoice page. */
export async function invoiceReminders(ctx: StaffContext, invoiceId: string) {
  const rows = await scopedDb(ctx).reminderLog.findMany({ where: { invoiceId }, orderBy: { createdAt: "desc" } });
  const userIds = [...new Set(rows.map((r) => r.sentById).filter((x): x is string => !!x))];
  const users = userIds.length
    ? await db.user.findMany({ where: { id: { in: userIds }, memberships: { some: { companyId: ctx.companyId } } }, select: { id: true, name: true } })
    : [];
  const pending = await db.outboundEmail.findMany({ where: { companyId: ctx.companyId, status: "held", reminderKey: { in: rows.map((r) => r.dedupeKey) } }, select: { reminderKey: true } });
  const held = new Set(pending.map((x) => x.reminderKey));
  return rows.map((r) => ({
    held: held.has(r.dedupeKey),
    id: r.id,
    type: r.type,
    toEmail: r.toEmail,
    delivered: r.delivered,
    createdAt: r.createdAt.toISOString(),
    sentBy: users.find((u) => u.id === r.sentById)?.name ?? null,
  }));
}

// ───────────────────────── Settings ─────────────────────────

export async function getReminderSettings(ctx: StaffContext) {
  const c = await db.company.findUniqueOrThrow({
    where: { id: ctx.companyId },
    select: { remindersEnabled: true, reminderDaysBefore: true, reminderOverdueDays: true, reviewReminders: true },
  });
  return { enabled: c.remindersEnabled, daysBefore: c.reminderDaysBefore, overdueDays: c.reminderOverdueDays, review: c.reviewReminders };
}

export type ReminderSettingsView = Awaited<ReturnType<typeof getReminderSettings>>;

export const reminderSettingsInput = z
  .object({
    enabled: z.boolean(),
    review: z.boolean().default(false),
    daysBefore: z.coerce.number({ message: "Enter a number of days." }).int().min(0, "Use 0 to 30 days.").max(30, "Use 0 to 30 days."),
    overdueDays: z.string().transform((v, c) => {
      const parts = v.split(/[\s,]+/).filter(Boolean);
      const nums = parts.map(Number);
      if (nums.some((n) => !Number.isInteger(n) || n < 1 || n > 90)) {
        c.addIssue({ code: "custom", message: "Use whole days from 1 to 90, separated by commas." });
        return z.NEVER;
      }
      const uniq = [...new Set(nums)].sort((a, b) => a - b);
      if (uniq.length > 6) {
        c.addIssue({ code: "custom", message: "Use at most 6 days." });
        return z.NEVER;
      }
      return uniq;
    }),
  })
  .strict();

export async function updateReminderSettings(ctx: StaffContext, input: z.input<typeof reminderSettingsInput>, ip?: string) {
  authorize(ctx, "settings.manage");
  const d = reminderSettingsInput.parse(input);
  await db.company.update({
    where: { id: ctx.companyId },
    data: { remindersEnabled: d.enabled, reviewReminders: d.review, reminderDaysBefore: d.daysBefore, reminderOverdueDays: d.overdueDays },
  });
  await audit({ action: "settings.reminders", actorId: ctx.userId, companyId: ctx.companyId, targetType: "company", targetId: ctx.companyId, meta: d, ip });
}

