import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDownToLine, BedDouble, Banknote, FileSpreadsheet, Gauge, TrendingUp } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { formatISODate, formatMonthYear } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { flatParams } from "@/server/table";
import { rate, stReport } from "@/server/st/reports";
import { Button } from "@/components/ui/button";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { DescriptionList, PageBody, PageHeader, Section, StatTiles, TwoColumn } from "@/components/st/ui";

export const metadata: Metadata = { title: "Reports" };

const PERIOD_LABELS = { month: "This month", quarter: "This quarter", year: "This year", last_year: "Last year" } as const;
const pct = (x: number | null) => (x === null ? "—" : `${(x * 100).toFixed(1)}%`);
const per = (cents: number, n: number) => (n > 0 ? formatCents(Math.round(cents / n)) : "—");
const th = "px-4 py-2 max-md:px-2 max-md:first:pl-4 max-md:last:pr-4 text-left text-xs font-medium text-muted-foreground";
const td = "px-4 py-2 text-sm max-md:px-2 max-md:first:pl-4 max-md:last:pr-4 max-md:text-[13px]";
const num = "text-right tabular-nums whitespace-nowrap";

// Short-term performance (D-069). Occupancy, ADR and RevPAR follow the usual lodging definitions.
export default async function StReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "st.reports.view")) return <NoAccess />;
  const raw = flatParams(await searchParams);
  const r = await stReport(ctx, raw);
  const properties = r.properties;
  const qs = (over: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const merged: Record<string, string | null> = { period: r.period, property: r.propertyId, ...(r.period === "custom" ? { from: r.range.from, to: r.range.to } : {}), ...over };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    return p.toString();
  };
  const pill = (active: boolean) => cn("rounded-md px-3 py-1.5 text-sm font-medium max-lg:inline-flex max-lg:min-h-11 max-lg:items-center", active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground");
  const t = r.totals;
  const h = r.taskHealth;
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Reports" }]} />
      <PageHeader
        title="Reports"
        description={`${formatISODate(r.range.from)} to ${formatISODate(r.range.to)} · nights, rates and revenue for your short-term units`}
        actions={
          <>
            <Button asChild size="sm" variant="outline">
              <a href={`/api/reports/short-term?${qs({})}`}><ArrowDownToLine aria-hidden /> Download CSV</a>
            </Button>
            <Button asChild size="sm" variant="outline">
              <a href={`/api/reports/income-statement?year=${r.range.from.slice(0, 4)}${r.propertyId ? `&property=${r.propertyId}` : ""}`}><FileSpreadsheet aria-hidden /> Income statement</a>
            </Button>
          </>
        }
      />
      <PageBody>
        <div className="flex flex-wrap items-center gap-3">
          <nav aria-label="Period" className="flex flex-wrap gap-1 rounded-lg border p-1">
            {(Object.keys(PERIOD_LABELS) as (keyof typeof PERIOD_LABELS)[]).map((p) => (
              <Link key={p} href={`/st/reports?${qs({ period: p, from: null, to: null })}`} className={pill(r.period === p)} aria-current={r.period === p ? "page" : undefined}>
                {PERIOD_LABELS[p]}
              </Link>
            ))}
          </nav>
          <form className="flex flex-wrap items-end gap-2" action="/st/reports">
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
            <Button type="submit" size="sm" variant={r.period === "custom" ? "default" : "outline"}>Apply dates</Button>
          </form>
          {properties.length > 1 && (
            <nav aria-label="Property" className="flex flex-wrap gap-1 rounded-lg border p-1">
              <Link href={`/st/reports?${qs({ property: null })}`} className={pill(!r.propertyId)}>All properties</Link>
              {properties.map((p) => (
                <Link key={p.id} href={`/st/reports?${qs({ property: p.id })}`} className={pill(r.propertyId === p.id)}>{p.name}</Link>
              ))}
            </nav>
          )}
        </div>

        <StatTiles
          items={[
            { label: "Occupancy", value: pct(rate(t.sold, t.forSale)), hint: `${t.sold} of ${t.forSale} nights sold`, icon: BedDouble },
            { label: "Average nightly rate", value: per(t.revenueCents, t.sold), hint: "room revenue ÷ nights sold", icon: TrendingUp },
            { label: "Revenue per available night", value: per(t.revenueCents, t.forSale), hint: "room revenue ÷ nights for sale", icon: Gauge },
            { label: "Room revenue", value: formatCents(t.revenueCents), hint: r.showMoney ? `${formatCents(t.cashCents)} received in the period` : `${t.stays} arrivals`, icon: Banknote },
          ]}
        />

        <Section title="By month" description="Nights for sale count from the day each listing went live. Room revenue is lodging after discounts, before fees and taxes, on the nights it covers." flush>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b">
                <tr>
                  <th className={th}>Month</th>
                  <th className={cn(th, "text-right")}>Nights sold</th>
                  <th className={cn(th, "text-right")}>Occupancy</th>
                  <th className={cn(th, "text-right")}>Avg. rate</th>
                  <th className={cn(th, "text-right")}>Rev. per night</th>
                  <th className={cn(th, "text-right")}>Room revenue</th>
                  {r.showMoney && <th className={cn(th, "text-right")}>Received</th>}
                </tr>
              </thead>
              <tbody className="divide-y">
                {r.months.filter((m) => m.forSale || m.sold || m.cashCents).map((m) => (
                  <tr key={m.month}>
                    <td className={cn(td, "whitespace-nowrap")}>{formatMonthYear(m.month)}</td>
                    <td className={cn(td, num)}>{m.sold} / {m.forSale}</td>
                    <td className={cn(td, num)}>{pct(rate(m.sold, m.forSale))}</td>
                    <td className={cn(td, num)}>{per(m.revenueCents, m.sold)}</td>
                    <td className={cn(td, num)}>{per(m.revenueCents, m.forSale)}</td>
                    <td className={cn(td, num)}>{formatCents(m.revenueCents)}</td>
                    {r.showMoney && <td className={cn(td, num)}>{formatCents(m.cashCents)}</td>}
                  </tr>
                ))}
                <tr className="bg-muted/40 font-medium">
                  <td className={td}>Total</td>
                  <td className={cn(td, num)}>{t.sold} / {t.forSale}</td>
                  <td className={cn(td, num)}>{pct(rate(t.sold, t.forSale))}</td>
                  <td className={cn(td, num)}>{per(t.revenueCents, t.sold)}</td>
                  <td className={cn(td, num)}>{per(t.revenueCents, t.forSale)}</td>
                  <td className={cn(td, num)}>{formatCents(t.revenueCents)}</td>
                  {r.showMoney && <td className={cn(td, num)}>{formatCents(t.cashCents)}</td>}
                </tr>
              </tbody>
            </table>
          </div>
        </Section>

        <TwoColumn>
          <Section title="By unit" flush>
            {r.units.length ? (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="border-b">
                    <tr>
                      <th className={th}>Unit</th>
                      <th className={cn(th, "text-right")}>Occupancy</th>
                      <th className={cn(th, "text-right")}>Avg. rate</th>
                      <th className={cn(th, "text-right")}>Room revenue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {r.units.map((u) => (
                      <tr key={u.id}>
                        <td className={td}>{u.name}<span className="block text-xs text-muted-foreground">{u.property}</span></td>
                        <td className={cn(td, num)}>{pct(rate(u.sold, u.forSale))}</td>
                        <td className={cn(td, num)}>{per(u.revenueCents, u.sold)}</td>
                        <td className={cn(td, num)}>{formatCents(u.revenueCents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="px-4 py-6 text-sm text-muted-foreground">No short-term units with a listing.</p>
            )}
          </Section>
          {r.showTasks && (
            <Section title="Task health" description="Tasks due in the period.">
              <DescriptionList
                items={[
                  { label: "Due", value: h.total },
                  { label: "Done", value: `${h.done}${h.done ? ` · ${pct(rate(h.onTime, h.done))} on time` : ""}` },
                  { label: "Still open", value: h.open },
                  { label: "Overdue now", value: <span className={h.overdue ? "text-red-600 dark:text-red-400" : undefined}>{h.overdue}</span> },
                  { label: "Cancelled", value: h.cancelled },
                ]}
              />
            </Section>
          )}
        </TwoColumn>
      </PageBody>
    </>
  );
}
