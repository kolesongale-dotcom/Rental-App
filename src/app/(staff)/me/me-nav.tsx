"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const ITEMS = [
  { title: "Profile", href: "/me/profile" },
  { title: "Security", href: "/me/security" },
  { title: "Notifications", href: "/me/notifications" },
  { title: "Appearance", href: "/me/appearance" },
];

export function MeNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Account settings" className="-mx-1 flex gap-1 overflow-x-auto [scrollbar-width:none] lg:w-48 lg:flex-col">
      {ITEMS.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          aria-current={pathname === i.href ? "page" : undefined}
          className={cn(
            "flex shrink-0 items-center rounded-md px-3 py-2 text-sm transition-colors max-lg:min-h-11",
            pathname === i.href ? "bg-muted font-medium" : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          {i.title}
        </Link>
      ))}
    </nav>
  );
}
