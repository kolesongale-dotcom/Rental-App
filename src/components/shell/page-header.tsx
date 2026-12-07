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

export type Crumb = { title: string; href?: string };

/** Breadcrumb bar at the top of a module page (OpenKOS AppSidebarHeader / Openfront header). */
export function ModuleHeader({ crumbs, variant = "lt" }: { crumbs: Crumb[]; variant?: "lt" | "st" }) {
  return (
    <header
      className={
        variant === "lt"
          ? "flex h-16 shrink-0 items-center gap-2 border-b border-sidebar-border/50 px-6 transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-12 md:px-4"
          : "flex h-16 shrink-0 items-center gap-2 border-b px-4"
      }
    >
      <div className="flex items-center gap-2">
        <SidebarTrigger className="-ml-1" />
        {variant === "st" && <Separator orientation="vertical" className="mr-2 data-[orientation=vertical]:h-4" />}
        <Breadcrumb>
          <BreadcrumbList>
            {crumbs.map((c, i) => (
              <Fragment key={`${c.title}-${i}`}>
                {i > 0 && <BreadcrumbSeparator className={variant === "st" && i < crumbs.length - 2 ? "hidden md:block" : ""} />}
                <BreadcrumbItem className={variant === "st" && i < crumbs.length - 2 ? "hidden md:block" : ""}>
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
