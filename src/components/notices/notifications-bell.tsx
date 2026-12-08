"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { loadNoticesAction, openNoticeAction, readAllNoticesAction, unreadNoticesAction } from "@/app/(staff)/notifications/actions";
import { NoticeItems, type NoticeItem } from "./notice-items";

/** The staff bell (D-084): unread count, the latest notices, and a link to all of them. */
export function NotificationsBell({ initialUnread }: { initialUnread: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(initialUnread);
  const [items, setItems] = useState<NoticeItem[] | null>(null);
  const [loading, startLoading] = useTransition();

  // Keep the count fresh while the app is open.
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") unreadNoticesAction().then(setUnread).catch(() => undefined);
    }, 60_000);
    return () => clearInterval(t);
  }, []);

  const load = () =>
    startLoading(async () => {
      const r = await loadNoticesAction();
      setItems(r.items);
      setUnread(r.unread);
    });

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) load();
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative size-9" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}>
          <Bell className="size-4" />
          {unread > 0 && (
            <span className="absolute top-1 right-1 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-4 font-semibold text-primary-foreground tabular-nums" aria-hidden>
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(24rem,calc(100vw-1.5rem))] p-0">
        <div className="flex items-center justify-between gap-2 border-b px-4 py-2.5">
          <p className="text-sm font-medium">Notifications</p>
          {unread > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="h-8"
              onClick={() =>
                startLoading(async () => {
                  await readAllNoticesAction();
                  setUnread(0);
                  setItems((p) => p?.map((n) => ({ ...n, read: true })) ?? p);
                })
              }
            >
              Mark all read
            </Button>
          )}
        </div>
        <div className="max-h-[min(28rem,70vh)] overflow-y-auto">
          {items === null ? (
            <div className="flex justify-center py-6">
              <Spinner />
            </div>
          ) : (
            <NoticeItems
              compact
              items={items}
              onOpen={(n) => {
                setOpen(false);
                if (!n.read) setUnread((u) => Math.max(0, u - 1));
                openNoticeAction(n.id).then((href) => href && router.push(href));
              }}
            />
          )}
        </div>
        <div className="flex items-center justify-between border-t px-4 py-2 text-sm">
          <Link href="/notifications" className="font-medium hover:underline" onClick={() => setOpen(false)}>
            See all
          </Link>
          <Link href="/me/notifications" className="text-muted-foreground hover:underline" onClick={() => setOpen(false)}>
            Settings
          </Link>
        </div>
        {loading && items !== null && <span className="sr-only" role="status">Loading</span>}
      </PopoverContent>
    </Popover>
  );
}
