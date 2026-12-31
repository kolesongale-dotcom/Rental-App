import "server-only";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { canSendNow, sendMail } from "@/lib/mail";
import { staffNoticeEmail, tenantNoticeEmail } from "@/lib/mail/templates";
import { canProperty, resolveScope } from "@/lib/permissions/authorize";
import type { StaffNotice } from "@/generated/prisma/client";

/**
 * Notices (D-076, D-084). Every notice lands in the app: the staff bell, the tenant portal's
 * Notifications page, or a guest's trip page. Staff also get an email for the kinds they ticked
 * under My Account → Notifications, and only while a real email service is connected. Tenants
 * get both. Sending never blocks or fails the action that caused it.
 */

type NoticeInfo = { title: string; hint: string; /** any one of these */ permissions: string[]; /** false: in the app only */ emailable?: boolean };

export const STAFF_NOTICES: Record<StaffNotice, NoticeInfo> = {
  new_booking: { title: "New bookings and booking requests", hint: "From the guest website: dates, place and guest.", permissions: ["reservations.manage"] },
  request_waiting: { title: "Booking requests waiting 72 hours", hint: "When a guest's request still has no answer. The dates stay held until you accept or decline.", permissions: ["reservations.manage"] },
  booking_cancelled: { title: "Cancelled stays", hint: "Including stays released automatically because they weren't paid.", permissions: ["reservations.view"] },
  hold_releasing: { title: "Unpaid stays about to be released", hint: "A day ahead, so there's time to keep the hold.", permissions: ["st.payments.manage"] },
  guest_message: { title: "Guest messages", hint: "At most one per conversation every 30 minutes.", permissions: ["messages.view"] },
  agreement_status: { title: "Rental agreements", hint: "When a guest signs, and when one is still unsigned 3 days before check-in.", permissions: ["reservations.view"] },
  deposit_to_settle: { title: "Deposits to settle", hint: "After a guest checks out.", permissions: ["st.payments.manage"] },
  weekly_moves: { title: "Weekly arrivals and departures", hint: "Wednesday mornings: guest check-ins and check-outs, tenant move-ins and move-outs for the next 7 days.", permissions: ["reservations.view", "leases.view"] },
  tenant_payment: { title: "Payments reported by tenants", hint: "Waiting for you to confirm them.", permissions: ["payments.verify"] },
  rent_overdue: { title: "Late rent", hint: "The day after rent was due and still unpaid.", permissions: ["payments.view"] },
  late_fee_charged: { title: "Late fees charged", hint: "When a late fee is added to a tenant's invoice.", permissions: ["payments.view"] },
  lease_ending: { title: "Leases ending", hint: "60 and 30 days before a lease ends, and when one goes month-to-month.", permissions: ["leases.view"] },
  repair_request: { title: "Repair requests from tenants", hint: "Sent from the tenant portal.", permissions: ["maintenance.update"] },
  urgent_repair: { title: "Urgent repair requests", hint: "Ones the tenant marked urgent.", permissions: ["maintenance.update"] },
  outbox_waiting: { title: "Emails waiting for review", hint: "Once a day while reminders sit in the Outbox.", permissions: ["settings.manage"] },
  email_failed: { title: "Emails that couldn't be sent", hint: "Shown in the app only.", permissions: ["settings.manage"], emailable: false },
};
/** Older name kept for the settings page. */
export const NOTICE_LABELS = STAFF_NOTICES;

/** Staff emails go out only when a real email service is set up (the test driver counts). */
export const emailConnected = async () => env().MAIL_DRIVER !== "log" && (await canSendNow());

type Recipient = { id: string; email: string; name: string; emailNotices: StaffNotice[]; canSee: (propertyId: string) => boolean; has: (permission: string) => boolean };

/** Active staff whose role has one of the notice's permissions. */
export async function staffAudience(companyId: string, kind: StaffNotice): Promise<Recipient[]> {
  const members = await db.membership.findMany({
    where: { companyId, user: { status: "active" }, role: { isActive: true, permissions: { some: { permission: { in: STAFF_NOTICES[kind].permissions } } } } },
    select: { user: { select: { id: true, email: true, name: true, emailNotices: true } }, role: { select: { permissions: { select: { permission: true } } } }, propertyAccess: { select: { propertyId: true } } },
  });
  return members.map((m) => {
    const perms = new Set(m.role.permissions.map((p) => p.permission));
    const scope = resolveScope(perms, m.propertyAccess.map((a) => a.propertyId));
    return { ...m.user, canSee: (propertyId: string) => canProperty({ propertyScope: scope }, propertyId), has: (permission: string) => perms.has(permission) };
  });
}

/** Who gets a notice about this property (or about the company, with no property). */
export async function staffRecipients(companyId: string, propertyId: string | null, kind: StaffNotice) {
  return (await staffAudience(companyId, kind)).filter((u) => !propertyId || u.canSee(propertyId));
}

const isUnique = (e: unknown) => (e as { code?: string })?.code === "P2002";

export type StaffNoticeInput = {
  companyId: string;
  propertyId: string | null;
  kind: StaffNotice;
  subject: string;
  lines: string[];
  path: string;
  action: string;
  /** Once per event: the same key never makes a second notice for the same person. */
  dedupeKey?: string;
  /** The person who did it doesn't need telling. */
  exceptUserId?: string | null;
};

/** Give one staff member a notice, and email it if they asked for that kind. False if they already had it. */
export async function deliverStaffNotice(u: Pick<Recipient, "id" | "email" | "name" | "emailNotices">, n: StaffNoticeInput) {
  const wantsEmail = STAFF_NOTICES[n.kind].emailable !== false && u.emailNotices.includes(n.kind) && (await emailConnected());
  let id: string;
  try {
    id = (
      await db.notification.create({
        data: { companyId: n.companyId, audience: "staff", userId: u.id, propertyId: n.propertyId, kind: n.kind, title: n.subject, body: n.lines.join("\n\n"), href: n.path, dedupeKey: n.dedupeKey ? `${n.dedupeKey}:${u.id}` : null },
        select: { id: true },
      })
    ).id;
  } catch (e) {
    if (isUnique(e)) return false;
    throw e;
  }
  if (wantsEmail) {
    const ok = await sendMail(staffNoticeEmail({ to: u.email, name: u.name.split(" ")[0] || u.name, template: `staff_${n.kind}`, subject: n.subject, lines: n.lines, url: `${env().APP_URL}${n.path}`, action: n.action }), { companyId: n.companyId });
    if (ok) await db.notification.update({ where: { id }, data: { emailed: true } });
  }
  return true;
}

/** Notify every staff member who should hear about it. Returns how many got it. */
export async function notifyStaff(n: StaffNoticeInput) {
  try {
    const people = (await staffRecipients(n.companyId, n.propertyId, n.kind)).filter((u) => u.id !== n.exceptUserId);
    let count = 0;
    for (const u of people) if (await deliverStaffNotice(u, n)) count++;
    return count;
  } catch (e) {
    console.error("[notify-staff]", n.kind, e);
    return 0;
  }
}

// ───────────────────────── Tenants ─────────────────────────

export type TenantNoticeKind = "payment_confirmed" | "payment_questioned" | "repair_update" | "late_fee" | "lease_renewal";

/**
 * A notice to tenants: in the portal, and by email to those with an address (D-084).
 * Returns how many tenants got it.
 */
export async function notifyTenants(n: { companyId: string; propertyId: string | null; tenantIds: string[]; kind: TenantNoticeKind; subject: string; lines: string[]; path: string; action: string; dedupeKey?: string; email?: boolean }) {
  try {
    const company = await db.company.findUniqueOrThrow({ where: { id: n.companyId }, select: { name: true, phone: true, email: true } });
    const tenants = await db.tenant.findMany({ where: { id: { in: [...new Set(n.tenantIds)] }, companyId: n.companyId, deletedAt: null }, select: { id: true, firstName: true, email: true } });
    let count = 0;
    for (const t of tenants) {
      let id: string;
      try {
        id = (
          await db.notification.create({
            data: { companyId: n.companyId, audience: "tenant", tenantId: t.id, propertyId: n.propertyId, kind: n.kind, title: n.subject, body: n.lines.join("\n\n"), href: n.path, dedupeKey: n.dedupeKey ? `${n.dedupeKey}:${t.id}` : null },
            select: { id: true },
          })
        ).id;
      } catch (e) {
        if (isUnique(e)) continue;
        throw e;
      }
      count++;
      if (n.email !== false && t.email) {
        const contact = [company.phone, company.email].filter(Boolean).join(" · ");
        const ok = await sendMail(
          tenantNoticeEmail({ to: t.email, firstName: t.firstName, template: `tenant_${n.kind}`, subject: n.subject, lines: n.lines, url: `${env().APP_URL}${n.path}`, action: n.action, sign: contact ? `${company.name} · ${contact}` : company.name }),
          { companyId: n.companyId },
        );
        if (ok) await db.notification.update({ where: { id }, data: { emailed: true } });
      }
    }
    return count;
  } catch (e) {
    console.error("[notify-tenants]", n.kind, e);
    return 0;
  }
}

/** Everyone on a lease. */
export async function leaseTenantIds(leaseId: string) {
  return (await db.leaseTenant.findMany({ where: { leaseId }, select: { tenantId: true } })).map((t) => t.tenantId);
}
