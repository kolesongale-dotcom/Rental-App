import type { Metadata } from "next";
import Link from "next/link";
import { Building2, CalendarDays, Settings, type LucideIcon } from "lucide-react";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/session";
import { canUseModule } from "@/lib/permissions/authorize";
import { greetingFor, hourIn } from "@/lib/time";
import { canOpenModule } from "@/components/shell/nav-config";

export const metadata: Metadata = { title: "Home" };

type Block = { key: string; title: string; href: string; icon: LucideIcon; description: string; pages: string[] };

const BLOCKS: (Block & { module: "lt" | "st" | "admin" })[] = [
  {
    key: "lt",
    module: "lt",
    title: "Long-Term Rentals",
    href: "/lt",
    icon: Building2,
    description: "Properties, leases, tenants, rent and maintenance.",
    pages: ["Dashboard", "Properties", "Leases", "Tenants", "Invoices", "Payments", "Maintenance", "Reports"],
  },
  {
    key: "st",
    module: "st",
    title: "Short-Term Rentals",
    href: "/st",
    icon: CalendarDays,
    description: "Stays, calendar, rates and guests.",
    pages: ["Calendar", "Reservations", "Properties", "Rates", "Guests", "Messages", "Reports"],
  },
  {
    key: "admin",
    module: "admin",
    title: "Admin",
    href: "/admin",
    icon: Settings,
    description: "Users and roles, company settings, exports and the audit log.",
    pages: ["Users", "Roles", "Company settings", "Exports", "Audit log"],
  },
];

/** Launcher: block structure from launcher-reference.png only, neutral look (D-019). */
export default async function LauncherPage() {
  const ctx = await requireStaff();
  const company = await db.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select: { timeZone: true } });
  const greeting = greetingFor(hourIn(company.timeZone));
  const blocks = BLOCKS.filter((b) => canOpenModule(ctx.permissions, b.module, canUseModule(ctx, b.module)));
  const firstName = ctx.name.split(" ")[0];

  return (
    <main id="main" className="flex-1 bg-zinc-50 py-10 font-[family-name:var(--font-geist-sans)] dark:bg-background sm:py-14">
      <div className="mx-auto max-w-[58rem] px-4">
        <div className="border-y border-border py-8">
          <h1 className="text-3xl font-semibold tracking-tight">
            {greeting}, {firstName}
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">Where are you working today?</p>
        </div>

        {blocks.length === 0 ? (
          <p className="py-10 text-sm text-muted-foreground">
            Your role doesn&apos;t include any areas yet. Ask an owner or admin to update your access.
          </p>
        ) : (
          <ul className="grid gap-3.5 border-b border-border py-8 sm:grid-cols-2 lg:grid-cols-3">
            {blocks.map((b) => (
              <li key={b.key} className="flex">
                <Link
                  href={b.href}
                  className="group flex w-full flex-col border border-zinc-200 bg-white p-[22px] text-foreground transition-[border-color,box-shadow] duration-150 hover:border-zinc-900 hover:shadow-[inset_0_-2px_0_0_var(--color-zinc-900)] focus-visible:border-zinc-900 focus-visible:shadow-[inset_0_-2px_0_0_var(--color-zinc-900)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none dark:border-border dark:bg-card dark:hover:border-foreground dark:hover:shadow-[inset_0_-2px_0_0_var(--color-foreground)]"
                >
                  <span className="flex size-10 items-center justify-center bg-muted" aria-hidden>
                    <b.icon className="size-5" />
                  </span>
                  <h2 className="mt-4 text-lg font-semibold">{b.title}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">{b.description}</p>
                  <p className="mt-auto pt-5 text-xs leading-5 text-muted-foreground">{b.pages.join(" · ")}</p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
