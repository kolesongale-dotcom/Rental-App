"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CreditCard, Ellipsis, FileText, House, Wrench } from "lucide-react";
import { BottomBar } from "@/components/shell/bottom-bar";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/portal", label: "Home", exact: true },
  { href: "/portal/billing", label: "Billing" },
  { href: "/portal/lease", label: "Lease" },
  { href: "/portal/maintenance", label: "Repairs" },
  { href: "/portal/documents", label: "Documents" },
  { href: "/portal/notifications", label: "Notifications" },
];

export function PortalNav({ unread = 0 }: { unread?: number }) {
  const path = usePathname();
  return (
    <nav aria-label="Portal" className="mx-auto hidden w-full max-w-5xl overflow-x-auto px-4 lg:block">
      <ul className="-mb-px flex min-w-max gap-5">
        {ITEMS.map((i) => {
          const active = i.exact ? path === i.href : path === i.href || path.startsWith(`${i.href}/`);
          return (
            <li key={i.href}>
              <Link
                href={i.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center border-b-2 text-sm font-medium",
                  active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {i.label}
                {i.href === "/portal/notifications" && unread > 0 && (
                  <span className="ml-1.5 rounded-full bg-primary px-1.5 text-[11px] leading-5 font-semibold text-primary-foreground tabular-nums">
                    {unread > 99 ? "99+" : unread}
                    <span className="sr-only"> unread</span>
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Phones and small tablets: the four everyday pages, and the rest behind More (D-089). */
export function PortalBottomBar({ unread = 0 }: { unread?: number }) {
  return (
    <BottomBar
      label="Portal"
      tabs={[
        { key: "home", label: "Home", icon: House, href: "/portal", exact: true },
        { key: "billing", label: "Billing", icon: CreditCard, href: "/portal/billing" },
        { key: "repairs", label: "Repairs", icon: Wrench, href: "/portal/maintenance" },
        { key: "lease", label: "Lease", icon: FileText, href: "/portal/lease" },
        {
          key: "more",
          label: "More",
          icon: Ellipsis,
          count: unread,
          groups: [{ items: [{ title: "Documents", href: "/portal/documents" }, { title: "Notifications", href: "/portal/notifications", count: unread }] }],
        },
      ]}
    />
  );
}
