"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
} from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import { NAV, type ModuleKey } from "./nav-config";

/**
 * Module chrome below the shared top bar. Long-Term and Admin use the
 * OpenKOS inset sidebar with UPPERCASE sections; Short-Term uses the
 * Openfront sidebar. The account menu lives in the top bar, so the
 * sidebars have no user footer.
 */
export function ModuleShell({
  module,
  permissions,
  defaultOpen,
  children,
}: {
  module: ModuleKey;
  permissions: string[];
  defaultOpen: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const nav = NAV[module];
  const perms = new Set(permissions);
  const inset = module !== "st";
  const sections = nav.sections
    .map((s) => ({ ...s, items: s.items.filter((i) => !i.permission || perms.has(i.permission)) }))
    .filter((s) => s.items.length > 0);

  const isActive = (href: string, exact?: boolean) => (exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`));

  return (
    <SidebarProvider defaultOpen={defaultOpen} className={cn("min-h-[calc(100svh-3.5rem)]", module === "st" ? "theme-st" : "theme-lt")}>
      <Sidebar
        variant={inset ? "inset" : "sidebar"}
        collapsible="icon"
        className="top-14! h-[calc(100svh-3.5rem)]!"
      >
        <SidebarHeader>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton size="lg" asChild tooltip={nav.title}>
                <Link href={`/${module}`}>
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-sidebar-primary text-xs font-semibold text-sidebar-primary-foreground" aria-hidden>
                    {module === "lt" ? "LT" : module === "st" ? "ST" : "A"}
                  </span>
                  <span className="truncate font-semibold">{nav.title}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>
        <SidebarContent>
          <div className="flex flex-col gap-4 py-1">
            {sections.map((section) => (
              <SidebarGroup key={section.title} className="px-2 py-0">
                <SidebarGroupLabel>{section.title}</SidebarGroupLabel>
                <SidebarMenu className="gap-0.5">
                  {section.items.map((item) => (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton asChild isActive={isActive(item.href, item.exact)} tooltip={item.title}>
                        <Link href={item.href}>
                          <item.icon />
                          <span>{item.title}</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroup>
            ))}
          </div>
        </SidebarContent>
        {!inset && <SidebarRail />}
      </Sidebar>
      <SidebarInset id="main" className="min-w-0 overflow-x-clip">
        {children}
      </SidebarInset>
    </SidebarProvider>
  );
}
