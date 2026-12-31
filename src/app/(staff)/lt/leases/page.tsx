import type { Metadata } from "next";
import { AlertCircle, CalendarClock, DollarSign, FileText } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { formatCents } from "@/lib/money";
import { flatParams } from "@/server/table";
import { leaseTable } from "@/server/lt/leases";
import { switcherProperties } from "@/server/portfolio";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { Heading } from "@/components/shared/heading";
import { StatCards } from "@/components/shared/stat-cards";
import { LeasesTable } from "@/components/lt/leases-table";
import { LEASE_STATUS_FILTER, PAYMENT_STATUS_FILTER } from "@/components/lt/lease-format";
import { leaseSheetDeps } from "../lease-deps";

export const metadata: Metadata = { title: "Leases" };

// Adapted from OpenKOS (Apache-2.0): leases index with stat cards.
export default async function LeasesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "leases.view")) return <NoAccess />;
  const raw = flatParams(await searchParams);
  const [{ data, sort, search, stats, ...info }, deps, properties] = await Promise.all([leaseTable(ctx, raw), leaseSheetDeps(ctx), switcherProperties(ctx)]);
  return (
    <>
      <ModuleHeader onPhone crumbs={[{ title: "Leases", href: "/lt/leases" }]} />
      <div className="workspace-enter flex h-full flex-1 flex-col gap-4 overflow-x-auto rounded-xl p-4">
        <StatCards
          stats={[
            { label: "Active Leases", value: stats.activeLeases, icon: FileText },
            { label: "Monthly Rent Roll", value: formatCents(stats.monthlyRentRollCents), icon: DollarSign, hint: "Active leases, per month" },
            { label: "Overdue", value: formatCents(stats.overdueCents), icon: AlertCircle, tone: stats.overdueCents > 0 ? "danger" : "default" },
            { label: "Ending in 60 Days", value: stats.expiringSoon, icon: CalendarClock, tone: stats.expiringSoon > 0 ? "warning" : "default" },
          ]}
        />
        <LeasesTable
          title={<Heading title="Leases" description="Who rents what, for how long and at what rent" />}
          rows={data}
          info={info}
          params={{ ...raw, sort, search, per_page: String(info.perPage), page: String(info.page) }}
          filters={[
            LEASE_STATUS_FILTER,
            PAYMENT_STATUS_FILTER,
            ...(properties.length > 1 ? [{ key: "properties", label: "Properties", options: properties.map((p) => ({ value: p.id, label: p.name })) }] : []),
          ]}
          {...deps}
        />
      </div>
    </>
  );
}
