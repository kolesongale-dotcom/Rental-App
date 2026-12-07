import type { Metadata } from "next";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { formatCents } from "@/lib/money";
import { flatParams } from "@/server/table";
import { paymentTable } from "@/server/lt/payments";
import { NoAccess } from "@/components/shell/no-access";
import { StatCards } from "@/components/shared/stat-cards";
import { PaymentsTable } from "@/components/lt/payments-table";
import { LeaseFrame, loadLeaseFrame } from "../frame";

export const metadata: Metadata = { title: "Lease payments" };

export default async function LeasePaymentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireStaff();
  if (!can(ctx, "leases.view") || !can(ctx, "payments.view")) return <NoAccess />;
  const { id } = await params;
  const raw = flatParams(await searchParams);
  const data = await loadLeaseFrame(ctx, id);
  const { data: rows, sort, search, stats, ...info } = await paymentTable(ctx, raw, { leaseId: id });
  const owed = data.payment?.openInvoices.reduce((s, i) => s + i.balanceCents, 0);
  return (
    <LeaseFrame data={data} active="payments">
      <div className="space-y-4">
        <StatCards
          stats={[
            { label: "Collected This Month", value: formatCents(stats.collectedThisMonthCents), hint: `${stats.paymentsThisMonth} payment${stats.paymentsThisMonth === 1 ? "" : "s"}` },
            { label: "Awaiting Review", value: formatCents(stats.pendingCents), tone: stats.pendingCount ? "warning" : "default", hint: `${stats.pendingCount} reported` },
            ...(owed !== undefined ? [{ label: "Open Balance", value: formatCents(owed), hint: "All open invoices, including upcoming" }] : []),
          ]}
        />
        <PaymentsTable
          rows={rows}
          info={info}
          params={{ ...raw, sort, search, per_page: String(info.perPage), page: String(info.page) }}
          showLease={false}
          emptyMessage="No payments on this lease yet."
        />
      </div>
    </LeaseFrame>
  );
}
