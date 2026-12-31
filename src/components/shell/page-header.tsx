"use client";

import Link from "next/link";
import { Fragment } from "react";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";

export type Crumb = { title: string; href?: string };

/**
 * Breadcrumb bar at the top of a module page (OpenKOS AppSidebarHeader / Openfront header).
 * Hidden on phones, where the page's own title and back link say the same in less room;
 * `onPhone` keeps it for the few pages that have neither.
 */
export function ModuleHeader({ crumbs, variant = "lt", onPhone = false }: { crumbs: Crumb[]; variant?: "lt" | "st"; onPhone?: boolean }) {
  return (
    <header
      className={cn(
        !onPhone && "max-md:hidden",
        variant === "lt"
          ? "flex h-12 shrink-0 items-center gap-2 border-b border-sidebar-border/50 px-4 transition-[width,height] ease-linear lg:h-16 lg:group-has-data-[collapsible=icon]/sidebar-wrapper:h-12"
          : "flex h-12 shrink-0 items-center gap-2 border-b px-4 lg:h-16",
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        <SidebarTrigger className="-ml-1 max-lg:hidden" />
        {variant === "st" && <Separator orientation="vertical" className="mr-2 max-lg:hidden data-[orientation=vertical]:h-4" />}
        <Breadcrumb>
          <BreadcrumbList className="flex-nowrap whitespace-nowrap">
            {crumbs.map((c, i) => (
              <Fragment key={`${c.title}-${i}`}>
                {i > 0 && <BreadcrumbSeparator className={i < crumbs.length - 1 ? "hidden md:block" : ""} />}
                <BreadcrumbItem className={i < crumbs.length - 2 ? "hidden md:block" : ""}>
                  {i === crumbs.length - 1 || !c.href ? (
                    <BreadcrumbPage>{c.title}</BreadcrumbPage>
                  ) : (
                    <BreadcrumbLink asChild>
                      <Link href={c.href}>{c.title}</Link>
                    </BreadcrumbLink>
                  )}
                </BreadcrumbItem>
              </Fragment>
            ))}
          </BreadcrumbList>
        </Breadcrumb>
      </div>
    </header>
  );
}
