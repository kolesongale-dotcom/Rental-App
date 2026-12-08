import type { Metadata } from "next";
import { AlertCircle, CalendarClock, Receipt } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { formatCents } from "@/lib/money";
import { flatParams } from "@/server/table";
import { invoiceTable } from "@/server/lt/invoices";
import { switcherProperties } from "@/server/portfolio";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { Heading } from "@/components/shared/heading";
import { StatCards } from "@/components/shared/stat-cards";
import { InvoicesTable } from "@/components/lt/invoices-table";
import { INVOICE_STATUS_FILTER } from "@/components/lt/lease-format";

export const metadata: Metadata = { title: "Invoices" };

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

// Adapted from OpenKOS (Apache-2.0): dashboard/rent "Collection Queue".
export default async function InvoicesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "invoices.view")) return <NoAccess />;
  const raw = flatParams(await searchParams);
  // Default view: what still needs collecting.
  const params = raw.status === undefined && !raw.search ? { ...raw, status: "overdue,pending,partial" } : raw;
  const [{ data, sort, search, stats, ...info }, properties] = await Promise.all([invoiceTable(ctx, params), switcherProperties(ctx)]);
  return (
    <>
      <ModuleHeader crumbs={[{ title: "Invoices", href: "/lt/invoices" }]} />
      <div className="workspace-enter flex h-full flex-1 flex-col gap-4 overflow-x-auto rounded-xl p-4">
        <Heading title="Invoices" description="Rent and charges to collect" />
        <StatCards
          stats={[
            { label: "Due Now", value: formatCents(stats.dueNowCents), icon: Receipt, hint: `${plural(stats.dueNowCount, "invoice")} due today or earlier${stats.billedAheadCents > 0 ? `; ${formatCents(stats.billedAheadCents)} billed ahead` : ""}` },
            { label: "Overdue", value: formatCents(stats.overdueCents), icon: AlertCircle, tone: stats.overdueCents > 0 ? "danger" : "default", hint: plural(stats.overdueCount, "invoice") },
            { label: "Due in 7 Days", value: formatCents(stats.dueSoonCents), icon: CalendarClock, hint: plural(stats.dueSoonCount, "invoice") },
          ]}
        />
        <InvoicesTable
          rows={data}
          info={info}
          params={{ ...params, sort, search, per_page: String(info.perPage), page: String(info.page) }}
          filters={[
            INVOICE_STATUS_FILTER,
            ...(properties.length > 1 ? [{ key: "properties", label: "Properties", options: properties.map((p) => ({ value: p.id, label: p.name })) }] : []),
          ]}
          emptyMessage="Nothing to collect right now."
        />
      </div>
    </>
  );
}
