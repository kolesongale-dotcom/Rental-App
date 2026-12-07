"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/portal", label: "Home", exact: true },
  { href: "/portal/billing", label: "Billing" },
  { href: "/portal/lease", label: "Lease" },
  { href: "/portal/maintenance", label: "Repairs" },
  { href: "/portal/documents", label: "Documents" },
];

export function PortalNav() {
  const path = usePathname();
  return (
    <nav aria-label="Portal" className="mx-auto w-full max-w-5xl overflow-x-auto px-4">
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
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
