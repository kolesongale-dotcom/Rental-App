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
    <nav aria-label="Account settings" className="flex gap-1 lg:w-48 lg:flex-col">
      {ITEMS.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          aria-current={pathname === i.href ? "page" : undefined}
          className={cn(
            "rounded-md px-3 py-2 text-sm transition-colors",
            pathname === i.href ? "bg-muted font-medium" : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          {i.title}
        </Link>
      ))}
    </nav>
  );
}
