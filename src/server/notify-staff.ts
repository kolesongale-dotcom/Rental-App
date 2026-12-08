import "server-only";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { sendMail } from "@/lib/mail";
import { staffNoticeEmail } from "@/lib/mail/templates";
import { canProperty, resolveScope } from "@/lib/permissions/authorize";
import type { StaffNotice } from "@/generated/prisma/client";

/**
 * Staff emails (D-076): new bookings and requests, guest messages, tenant payment reports and
 * repair requests. Each goes to active staff whose role can act on it, for a property they can
 * see, who left that email on in My Account → Notifications. Sending never blocks or fails the
 * guest's or tenant's action.
 */
export const NOTICE_PERMISSION: Record<StaffNotice, string> = {
  new_booking: "reservations.manage",
  guest_message: "messages.view",
  tenant_payment: "payments.verify",
  repair_request: "maintenance.update",
};

export const NOTICE_LABELS: Record<StaffNotice, { title: string; hint: string }> = {
  new_booking: { title: "New bookings and booking requests", hint: "From the guest website." },
  guest_message: { title: "Guest messages", hint: "At most one email per conversation every 30 minutes." },
  tenant_payment: { title: "Payments reported by tenants", hint: "Waiting for you to confirm them." },
  repair_request: { title: "Repair requests from tenants", hint: "Sent from the tenant portal." },
};

export async function staffRecipients(companyId: string, propertyId: string, kind: StaffNotice) {
  const members = await db.membership.findMany({
    where: { companyId, user: { status: "active", emailNotices: { has: kind } }, role: { isActive: true, permissions: { some: { permission: NOTICE_PERMISSION[kind] } } } },
    select: { user: { select: { id: true, email: true, name: true } }, role: { select: { permissions: { select: { permission: true } } } }, propertyAccess: { select: { propertyId: true } } },
  });
  return members
    .filter((m) => canProperty({ propertyScope: resolveScope(new Set(m.role.permissions.map((p) => p.permission)), m.propertyAccess.map((a) => a.propertyId)) }, propertyId))
    .map((m) => m.user);
}

export async function notifyStaff(n: { companyId: string; propertyId: string; kind: StaffNotice; subject: string; lines: string[]; path: string; action: string }) {
  try {
    const people = await staffRecipients(n.companyId, n.propertyId, n.kind);
    let sent = 0;
    for (const u of people) {
      const ok = await sendMail(staffNoticeEmail({ to: u.email, name: u.name.split(" ")[0] || u.name, template: `staff_${n.kind}`, subject: n.subject, lines: n.lines, url: `${env().APP_URL}${n.path}`, action: n.action }), { companyId: n.companyId });
      if (ok) sent++;
    }
    return sent;
  } catch (e) {
    console.error("[notify-staff]", n.kind, e);
    return 0;
  }
}
