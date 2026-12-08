import type { Metadata } from "next";
import { requireTenant } from "@/lib/auth/tenant-session";
import { tenantInbox } from "@/server/inbox";
import { NoticeItems } from "@/components/notices/notice-items";
import { MarkSeen } from "./mark-seen";

export const metadata: Metadata = { title: "Notifications" };

/** D-084: everything we've told this tenant, including copies of the emails they were sent. */
export default async function PortalNotificationsPage() {
  const t = await requireTenant();
  const { items, unread } = await tenantInbox(t);
  return (
    <>
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Notifications</h1>
        <p className="text-sm text-muted-foreground">Updates about your rent, payments, repairs and lease, including copies of the emails we sent you.</p>
      </div>
      <section className="overflow-hidden rounded-xl border bg-card shadow-2xs">
        <NoticeItems items={items} empty="Nothing yet." />
      </section>
      {unread > 0 && <MarkSeen />}
    </>
  );
}
