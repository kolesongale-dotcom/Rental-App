import type { Metadata } from "next";
import { requireStaff } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { Heading } from "@/components/shared/heading";
import { NOTICE_LABELS, NOTICE_PERMISSION } from "@/server/notify-staff";
import { NotificationsForm } from "./form";

export const metadata: Metadata = { title: "Notifications" };

// D-076: only the emails this person's role could receive are listed.
export default async function NotificationsPage() {
  const ctx = await requireStaff();
  const u = await db.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { emailNotices: true } });
  const items = (Object.keys(NOTICE_LABELS) as (keyof typeof NOTICE_LABELS)[])
    .filter((k) => ctx.permissions.has(NOTICE_PERMISSION[k]))
    .map((k) => ({ key: k, ...NOTICE_LABELS[k], on: u.emailNotices.includes(k) }));
  return (
    <div className="space-y-6">
      <Heading variant="small" title="Notifications" description={`Emails sent to ${ctx.email}`} />
      {items.length ? <NotificationsForm items={items} /> : <p className="text-sm text-muted-foreground">Your role doesn&apos;t get any notification emails.</p>}
    </div>
  );
}
