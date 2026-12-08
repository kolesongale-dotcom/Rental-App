"use client";

import { cn } from "@/lib/utils";
import { noticeTime } from "./format";

/** One list of notices (D-084), used by the staff bell and page, the tenant portal and the trip page. */
export type NoticeItem = { id: string; title: string; body: string; href: string | null; read: boolean; createdAt: string };


export function NoticeItems({ items, onOpen, compact = false, empty = "You're all caught up." }: { items: NoticeItem[]; onOpen?: (n: NoticeItem) => void; compact?: boolean; empty?: string }) {
  if (!items.length) return <p className="px-4 py-6 text-center text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="divide-y">
      {items.map((n) => {
        const inner = (
          <>
            <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-primary")} aria-hidden />
            <span className="min-w-0 flex-1">
              <span className={cn("block text-sm", n.read ? "text-foreground" : "font-medium")}>
                {!n.read && <span className="sr-only">Unread: </span>}
                {n.title}
              </span>
              {n.body && <span className={cn("mt-0.5 block text-xs whitespace-pre-line text-muted-foreground", compact && "line-clamp-2")}>{n.body}</span>}
              <span className="mt-1 block text-xs text-muted-foreground tabular-nums">{noticeTime(n.createdAt)}</span>
            </span>
          </>
        );
        return (
          <li key={n.id}>
            {onOpen && n.href ? (
              <button type="button" onClick={() => onOpen(n)} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none">
                {inner}
              </button>
            ) : (
              <div className="flex items-start gap-3 px-4 py-3">{inner}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
