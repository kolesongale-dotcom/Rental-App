import type { Metadata } from "next";
import Link from "next/link";
import { requireStaff } from "@/lib/auth/session";
import { staffInbox } from "@/server/inbox";
import { NoticeList } from "./list";

export const metadata: Metadata = { title: "Notifications" };

/** All of this person's notices (D-084), newest first. */
export default async function NotificationsPage() {
  const ctx = await requireStaff();
  const { items, unread } = await staffInbox(ctx, 200);
  return (
    <main id="main" className="theme-lt flex-1 bg-background">
      <div className="mx-auto w-full max-w-3xl px-4 py-6 md:px-6 lg:py-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-0.5">
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Notifications</h1>
            <p className="text-sm text-muted-foreground">
              {unread ? `${unread} unread` : "All read"} · <Link href="/me/notifications" className="hover:underline">Choose what&apos;s also emailed</Link>
            </p>
          </div>
        </div>
        <NoticeList items={items} unread={unread} />
      </div>
    </main>
  );
}
