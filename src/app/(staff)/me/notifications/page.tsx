import type { Metadata } from "next";
import { requireStaff } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { Heading } from "@/components/shared/heading";
import { emailConnected, STAFF_NOTICES } from "@/server/notify-staff";
import { NotificationsForm } from "./form";

export const metadata: Metadata = { title: "Notifications" };

// D-084: every notice shows under the bell; this page picks which are also emailed.
// Only the notices this person's role can get are listed.
export default async function NotificationsPage() {
  const ctx = await requireStaff();
  const u = await db.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { emailNotices: true } });
  const items = (Object.keys(STAFF_NOTICES) as (keyof typeof STAFF_NOTICES)[])
    .filter((k) => STAFF_NOTICES[k].permissions.some((p) => ctx.permissions.has(p)))
    .map((k) => ({ key: k, title: STAFF_NOTICES[k].title, hint: STAFF_NOTICES[k].hint, on: u.emailNotices.includes(k), emailable: STAFF_NOTICES[k].emailable !== false }));
  const connected = await emailConnected();
  return (
    <div className="space-y-6">
      <Heading
        variant="small"
        title="Notifications"
        description={connected ? `Everything below shows under the bell. Tick the ones you also want emailed to ${ctx.email}.` : "Everything below shows under the bell. Email isn't set up yet, so for now nothing is emailed."}
      />
      {items.length ? <NotificationsForm items={items} emailOn={connected} /> : <p className="text-sm text-muted-foreground">Your role doesn&apos;t get any notifications.</p>}
    </div>
  );
}
