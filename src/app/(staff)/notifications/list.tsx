"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { NoticeItems, type NoticeItem } from "@/components/notices/notice-items";
import { openNoticeAction, readAllNoticesAction } from "./actions";

export function NoticeList({ items, unread }: { items: NoticeItem[]; unread: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
      {unread > 0 && (
        <div className="flex justify-end border-b px-4 py-2">
          <Button variant="ghost" size="sm" disabled={pending} onClick={() => start(async () => { await readAllNoticesAction(); router.refresh(); })}>
            {pending && <Spinner />}
            Mark all read
          </Button>
        </div>
      )}
      <NoticeItems items={items} empty="No notifications yet." onOpen={(n) => openNoticeAction(n.id).then((href) => (href ? router.push(href) : router.refresh()))} />
    </section>
  );
}
