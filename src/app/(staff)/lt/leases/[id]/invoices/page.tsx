import type { Metadata } from "next";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { formatCents } from "@/lib/money";
import { flatParams } from "@/server/table";
import { invoiceTable } from "@/server/lt/invoices";
import { NoAccess } from "@/components/shell/no-access";
import { StatCards } from "@/components/shared/stat-cards";
import { InvoicesTable } from "@/components/lt/invoices-table";
import { LeaseFrame, loadLeaseFrame } from "../frame";

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export const metadata: Metadata = { title: "Lease invoices" };

// Adapted from OpenKOS (Apache-2.0): leases/invoices tab.
export default async function LeaseInvoicesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireStaff();
  if (!can(ctx, "leases.view") || !can(ctx, "invoices.view")) return <NoAccess />;
  const { id } = await params;
  const raw = flatParams(await searchParams);
  const data = await loadLeaseFrame(ctx, id);
  const { data: rows, sort, search, stats, ...info } = await invoiceTable(ctx, raw, { leaseId: id });
  return (
    <LeaseFrame data={data} active="invoices">
      <div className="space-y-4">
        <StatCards
          stats={[
            { label: "Due Now", value: formatCents(stats.dueNowCents), hint: `${plural(stats.dueNowCount, "invoice")} due today or earlier${stats.billedAheadCents > 0 ? `; ${formatCents(stats.billedAheadCents)} billed ahead` : ""}` },
            { label: "Overdue", value: formatCents(stats.overdueCents), tone: stats.overdueCents > 0 ? "danger" : "default", hint: `${stats.overdueCount} invoice${stats.overdueCount === 1 ? "" : "s"}` },
            { label: "Due in 7 Days", value: formatCents(stats.dueSoonCents), hint: `${stats.dueSoonCount} invoice${stats.dueSoonCount === 1 ? "" : "s"}` },
            { label: "Rent", value: formatCents(data.lease.rentCents), hint: "Per billing period" },
          ]}
        />
        <InvoicesTable
          rows={rows}
          info={info}
          params={{ ...raw, sort, search, per_page: String(info.perPage), page: String(info.page) }}
          showLease={false}
          emptyMessage="No invoices yet. Rent invoices are created automatically up to two months ahead."
        />
      </div>
    </LeaseFrame>
  );
}
