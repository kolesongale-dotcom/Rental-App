import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDownToLine, Banknote, FileSpreadsheet, Scale, Wallet } from "lucide-react";
import type { ReactNode } from "react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { formatISODate, formatMonthYear } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { flatParams } from "@/server/table";
import { financialReport } from "@/server/lt/dashboard";
import { switcherProperties } from "@/server/portfolio";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { Heading } from "@/components/shared/heading";
import { StatCards } from "@/components/shared/stat-cards";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Reports" };

const PERIOD_LABELS = { month: "This Month", quarter: "This Quarter", year: "This Year", last_year: "Last Year" } as const;

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-xl border bg-card shadow-2xs">
      <div className="border-b px-4 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {description && <p className="text-xs text-muted-foreground">{description}</p>}
      </div>
      <div className="overflow-x-auto">{children}</div>
    </section>
  );
}

const th = "px-4 py-2 max-md:px-2 max-md:first:pl-4 max-md:last:pr-4 text-left text-xs font-medium text-muted-foreground";
const td = "px-4 py-2 text-sm max-md:px-2 max-md:first:pl-4 max-md:last:pr-4 max-md:text-[13px]";
const num = "text-right tabular-nums whitespace-nowrap";
const net = (c: number) => <span className={c < 0 ? "text-red-600 dark:text-red-400" : undefined}>{formatCents(c)}</span>;

// Adapted from OpenKOS (Apache-2.0): financial dashboard (income vs expenses), plus Schedule E totals.
export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "lt.reports.view")) return <NoAccess />;
  const raw = flatParams(await searchParams);
  const [r, properties] = await Promise.all([financialReport(ctx, raw), switcherProperties(ctx)]);
  const qs = (over: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const merged: Record<string, string | null> = { period: r.period, property: r.propertyId, ...(r.period === "custom" ? { from: r.range.from, to: r.range.to } : {}), ...over };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    return p.toString();
  };
  const pill = (active: boolean) =>
    cn("inline-flex items-center rounded-md px-3 py-1.5 text-sm font-medium max-lg:min-h-11", active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground");
  return (
    <>
      <ModuleHeader crumbs={[{ title: "Reports", href: "/lt/reports" }]} />
      <div className="workspace-enter flex h-full flex-1 flex-col gap-4 overflow-x-auto rounded-xl p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <Heading title="Income and Expenses" description={`${formatISODate(r.range.from)} to ${formatISODate(r.range.to)} · cash received and money spent`} />
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <a href={`/api/reports/income-expenses?${qs({})}`}>
                <ArrowDownToLine className="size-4" /> Download CSV
              </a>
            </Button>
            <Button asChild variant="outline">
              <a href={`/api/reports/income-statement?year=${r.range.from.slice(0, 4)}${r.propertyId ? `&property=${r.propertyId}` : ""}`}>
                <FileSpreadsheet className="size-4" /> Income Statement
              </a>
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <nav aria-label="Period" className="flex flex-wrap gap-1 rounded-lg border p-1">
            {(Object.keys(PERIOD_LABELS) as (keyof typeof PERIOD_LABELS)[]).map((p) => (
              <Link key={p} href={`/lt/reports?${qs({ period: p, from: null, to: null })}`} className={pill(r.period === p)} aria-current={r.period === p ? "page" : undefined}>
                {PERIOD_LABELS[p]}
              </Link>
            ))}
          </nav>
          <form className="flex flex-wrap items-end gap-2" action="/lt/reports">
            <input type="hidden" name="period" value="custom" />
            {r.propertyId && <input type="hidden" name="property" value={r.propertyId} />}
            <label className="text-xs text-muted-foreground">
              From
              <input type="date" name="from" defaultValue={r.range.from} className="mt-1 block h-9 rounded-md border bg-background px-2 text-sm text-foreground" />
            </label>
            <label className="text-xs text-muted-foreground">
              To
              <input type="date" name="to" defaultValue={r.range.to} className="mt-1 block h-9 rounded-md border bg-background px-2 text-sm text-foreground" />
            </label>
            <Button type="submit" variant={r.period === "custom" ? "default" : "outline"}>
              Apply Dates
            </Button>
          </form>
          {properties.length > 1 && (
            <nav aria-label="Property" className="flex flex-wrap gap-1 rounded-lg border p-1">
              <Link href={`/lt/reports?${qs({ property: null })}`} className={pill(!r.propertyId)}>
                All Properties
              </Link>
              {properties.map((p) => (
                <Link key={p.id} href={`/lt/reports?${qs({ property: p.id })}`} className={pill(r.propertyId === p.id)}>
                  {p.name}
                </Link>
              ))}
            </nav>
          )}
        </div>

        <StatCards
          stats={[
            ...(r.showIncome ? [{ label: "Income", value: formatCents(r.totals.incomeCents), icon: Banknote, hint: r.totals.billedCents !== null ? `${formatCents(r.totals.billedCents)} rent billed in period` : undefined }] : []),
            ...(r.showExpenses ? [{ label: "Expenses", value: formatCents(r.totals.expenseCents), icon: Wallet, hint: "Voided expenses not counted" }] : []),
            ...(r.showIncome && r.showExpenses ? [{ label: "Net", value: net(r.totals.netCents), icon: Scale, tone: r.totals.netCents < 0 ? ("danger" as const) : ("default" as const) }] : []),
          ]}
        />

        <Section title="By Property">
          <table className="w-full">
            <thead className="border-b">
              <tr>
                <th className={th}>Property</th>
                {r.showIncome && <th className={cn(th, "text-right")}>Income</th>}
                {r.showExpenses && <th className={cn(th, "text-right")}>Expenses</th>}
                {r.showIncome && r.showExpenses && <th className={cn(th, "text-right")}>Net</th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {r.byProperty.map((p) => (
                <tr key={p.id}>
                  <td className={td}>{p.name}</td>
                  {r.showIncome && <td className={cn(td, num)}>{formatCents(p.incomeCents)}</td>}
                  {r.showExpenses && <td className={cn(td, num)}>{formatCents(p.expenseCents)}</td>}
                  {r.showIncome && r.showExpenses && <td className={cn(td, num)}>{net(p.netCents)}</td>}
                </tr>
              ))}
              <tr className="bg-muted/40 font-medium">
                <td className={td}>Total</td>
                {r.showIncome && <td className={cn(td, num)}>{formatCents(r.totals.incomeCents)}</td>}
                {r.showExpenses && <td className={cn(td, num)}>{formatCents(r.totals.expenseCents)}</td>}
                {r.showIncome && r.showExpenses && <td className={cn(td, num)}>{net(r.totals.netCents)}</td>}
              </tr>
            </tbody>
          </table>
        </Section>

        <div className="grid gap-4 xl:grid-cols-2">
          {r.showExpenses && (
            <Section title="Expenses by Schedule E Line" description="Totals for the matching lines of Schedule E (Form 1040).">
              {r.byCategory.length ? (
                <table className="w-full">
                  <thead className="border-b">
                    <tr>
                      <th className={th}>Line</th>
                      <th className={th}>Category</th>
                      <th className={cn(th, "text-right")}>Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {r.byCategory.map((c) => (
                      <tr key={c.id}>
                        <td className={cn(td, "tabular-nums text-muted-foreground")}>{c.line ?? "—"}</td>
                        <td className={td}>{c.name}</td>
                        <td className={cn(td, num)}>{formatCents(c.cents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="px-4 py-6 text-sm text-muted-foreground">No expenses in this period.</p>
              )}
            </Section>
          )}
          <Section title="By Month">
            <table className="w-full">
              <thead className="border-b">
                <tr>
                  <th className={th}>Month</th>
                  {r.showIncome && <th className={cn(th, "text-right")}>Income</th>}
                  {r.showExpenses && <th className={cn(th, "text-right")}>Expenses</th>}
                  {r.showIncome && r.showExpenses && <th className={cn(th, "text-right")}>Net</th>}
                </tr>
              </thead>
              <tbody className="divide-y">
                {r.byMonth.map((m) => (
                  <tr key={m.month}>
                    <td className={cn(td, "whitespace-nowrap")}>{formatMonthYear(`${m.month}-01`)}</td>
                    {r.showIncome && <td className={cn(td, num)}>{formatCents(m.incomeCents)}</td>}
                    {r.showExpenses && <td className={cn(td, num)}>{formatCents(m.expenseCents)}</td>}
                    {r.showIncome && r.showExpenses && <td className={cn(td, num)}>{net(m.netCents)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        </div>
      </div>
    </>
  );
}
