import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle, Banknote, CalendarClock, ChevronRight, Hourglass, KeyRound, Wallet, Wrench } from "lucide-react";
import type { ReactNode } from "react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { selectedPropertyId } from "@/lib/property-filter";
import { formatISODate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { ltOverview } from "@/server/lt/dashboard";
import { switcherProperties } from "@/server/portfolio";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { Heading } from "@/components/shared/heading";
import { StatCards } from "@/components/shared/stat-cards";
import { formatDateTime } from "@/components/shared/format";

export const metadata: Metadata = { title: "Long-Term Dashboard" };

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col rounded-xl border bg-card shadow-2xs">
      <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {action}
      </div>
      <div className="flex-1">{children}</div>
    </section>
  );
}

function AttentionRow({ href, icon: Icon, tone, title, detail }: { href: string; icon: typeof Wrench; tone: "red" | "amber" | "blue"; title: string; detail: string }) {
  const toneClass = { red: "bg-surface-red-icon text-surface-red-foreground", amber: "bg-surface-amber-icon text-surface-amber-foreground", blue: "bg-surface-blue-icon text-surface-blue-foreground" }[tone];
  return (
    <li>
      <Link href={href} className="flex items-center gap-3 px-4 py-3 hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:outline-none">
        <span className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${toneClass}`} aria-hidden>
          <Icon className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">{title}</span>
          <span className="block truncate text-xs text-muted-foreground">{detail}</span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </Link>
    </li>
  );
}

// Adapted from OpenKOS (Apache-2.0): dashboard overview (stats, needs attention, activity).
export default async function LtDashboardPage({ searchParams }: { searchParams: Promise<{ property?: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "lt.dashboard.view")) {
    // Roles without the dashboard (e.g. Maintenance Tech) land on their first section.
    const first = (
      [
        ["maintenance.view", "/lt/maintenance"],
        ["leases.view", "/lt/leases"],
        ["properties.view", "/lt/properties"],
      ] as const
    ).find(([p]) => can(ctx, p));
    if (first) redirect(first[1]);
    return <NoAccess />;
  }
  const propertyId = await selectedPropertyId(ctx, (await searchParams).property);
  const [o, properties] = await Promise.all([ltOverview(ctx, propertyId), switcherProperties(ctx)]);
  const q = propertyId ? `properties=${propertyId}` : "";
  const withQ = (path: string, extra = "") => `${path}${[extra, q].filter(Boolean).length ? "?" : ""}${[extra, q].filter(Boolean).join("&")}`;

  const stats = [
    ...(o.units
      ? [{ label: "Occupancy", value: o.units.occupancyPct === null ? "—" : `${o.units.occupancyPct}%`, icon: KeyRound, hint: `${o.units.occupied} of ${plural(o.units.total, "unit")} occupied` }]
      : []),
    ...(o.payments
      ? [{ label: "Collected This Month", value: formatCents(o.payments.collectedCents), icon: Banknote, hint: o.rent ? `${formatCents(o.rent.billedCents)} billed this month` : undefined }]
      : []),
    ...(o.rent
      ? [{ label: "Overdue Rent", value: formatCents(o.rent.overdueCents), icon: AlertTriangle, tone: o.rent.overdueCount ? ("warning" as const) : ("default" as const), hint: o.rent.overdueCount ? plural(o.rent.overdueCount, "invoice") : "Nothing overdue" }]
      : []),
    ...(o.expenses
      ? [{ label: "Expenses This Month", value: formatCents(o.expenses.thisMonthCents), icon: Wallet, hint: o.payments ? `Net ${formatCents(o.payments.collectedCents - o.expenses.thisMonthCents)}` : undefined }]
      : []),
  ];

  const attention: ReactNode[] = [];
  if (o.rent?.overdueCount)
    attention.push(<AttentionRow key="overdue" href={withQ("/lt/invoices", "status=overdue")} icon={AlertTriangle} tone="red" title={`${plural(o.rent.overdueCount, "overdue invoice")}`} detail={`${formatCents(o.rent.overdueCents)} past due`} />);
  if (o.rent?.dueTodayCount)
    attention.push(<AttentionRow key="today" href={withQ("/lt/invoices", "status=pending,partial")} icon={CalendarClock} tone="blue" title={`${plural(o.rent.dueTodayCount, "invoice")} due today`} detail={`${formatCents(o.rent.dueTodayCents)} to collect`} />);
  if (o.payments?.pendingCount)
    attention.push(<AttentionRow key="pending" href={withQ("/lt/payments", "status=pending")} icon={Hourglass} tone="amber" title={`${plural(o.payments.pendingCount, "payment")} to review`} detail={`${formatCents(o.payments.pendingCents)} reported by tenants`} />);
  if (o.maintenance?.open)
    attention.push(
      <AttentionRow
        key="tickets"
        href={withQ("/lt/maintenance")}
        icon={Wrench}
        tone={o.maintenance.pressing ? "red" : "amber"}
        title={`${plural(o.maintenance.open, "open maintenance ticket")}`}
        detail={o.maintenance.pressing ? `${o.maintenance.pressing} urgent or high priority` : "None urgent"}
      />,
    );
  for (const l of o.leasesEnding ?? [])
    attention.push(<AttentionRow key={l.id} href={`/lt/leases/${l.id}`} icon={CalendarClock} tone="blue" title={`Lease ends ${formatISODate(l.endDate)}`} detail={`${l.tenant} · ${l.property} · ${l.unit}`} />);

  return (
    <>
      <ModuleHeader crumbs={[{ title: "Dashboard" }]} />
      <div className="workspace-enter flex flex-1 flex-col gap-4 p-4">
        <Heading title="Dashboard" description={propertyId ? (properties.find((p) => p.id === propertyId)?.name ?? "") : "All your long-term properties"} />
        {stats.length > 0 && <StatCards stats={stats} />}
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Needs Attention">
            {attention.length ? (
              <ul className="divide-y">{attention}</ul>
            ) : (
              <p className="px-4 py-6 text-sm text-muted-foreground">All caught up: nothing overdue, nothing to review, no leases ending in the next 60 days.</p>
            )}
          </Panel>
          <Panel
            title="Recent Activity"
            action={
              can(ctx, "lt.reports.view") ? (
                <Link href="/lt/reports" className="tap text-xs font-medium text-primary underline-offset-4 hover:underline">
                  Open reports
                </Link>
              ) : undefined
            }
          >
            {o.activity.length ? (
              <ul className="divide-y">
                {o.activity.map((a) => {
                  const body = (
                    <>
                      <span className="block text-sm">
                        <span className="font-medium">{a.who}</span> {a.text}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {formatDateTime(a.at)}
                        {a.property ? ` · ${a.property}` : ""}
                      </span>
                    </>
                  );
                  return (
                    <li key={a.id}>
                      {a.href ? (
                        <Link href={a.href} className="block px-4 py-3 hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:outline-none">
                          {body}
                        </Link>
                      ) : (
                        <div className="px-4 py-3">{body}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="px-4 py-6 text-sm text-muted-foreground">No activity yet.</p>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
