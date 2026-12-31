"use client";

import { Building2, CalendarDays, Ellipsis, Settings } from "lucide-react";
import { usePathname } from "next/navigation";
import { BottomBar, type BarTab } from "./bottom-bar";
import { visibleSections, type ModuleKey } from "./nav-config";

const ICONS = { lt: Building2, st: CalendarDays, admin: Settings } as const;
const LABELS: Record<ModuleKey, string> = { lt: "Long-Term", st: "Short-Term", admin: "Admin" };

/**
 * One icon per area the person can open. Someone with a single area (a cleaner, a bookkeeper)
 * gets its pages as the icons instead, so the common ones are one tap away.
 */
export function StaffBottomBar({ modules, permissions }: { modules: ModuleKey[]; permissions: string[] }) {
  const path = usePathname();
  const perms = new Set(permissions);
  let tabs: BarTab[];
  if (modules.length === 1) {
    const items = visibleSections(modules[0], perms).flatMap((s) => s.items);
    const direct = items.length <= 5 ? items : items.slice(0, 4);
    const rest = items.slice(direct.length);
    tabs = direct.map((i) => ({ key: i.href, label: i.short ?? i.title, icon: i.icon, href: i.href, exact: i.exact }));
    if (rest.length) tabs.push({ key: "more", label: "More", icon: Ellipsis, groups: [{ items: rest }] });
  } else {
    tabs = modules.map((m) => ({
      key: m,
      label: LABELS[m],
      name: MODULE_NAMES[m],
      icon: ICONS[m],
      active: path === `/${m}` || path.startsWith(`/${m}/`),
      // The first page (Dashboard, Today) stands alone at the top, without a heading.
      groups: visibleSections(m, perms).map((s, i) => (i === 0 && s.items.length === 1 ? { items: s.items } : s)),
    }));
  }
  return <BottomBar tabs={tabs} label="Sections" className="font-[family-name:var(--font-geist-sans)]" />;
}

const MODULE_NAMES: Record<ModuleKey, string> = { lt: "Long-Term Rentals", st: "Short-Term Rentals", admin: "Admin" };
