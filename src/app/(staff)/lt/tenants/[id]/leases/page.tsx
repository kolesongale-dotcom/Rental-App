import type { Metadata } from "next";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { flatParams } from "@/server/table";
import { leaseTable } from "@/server/lt/leases";
import { NoAccess } from "@/components/shell/no-access";
import { LeasesTable } from "@/components/lt/leases-table";
import { LEASE_STATUS_FILTER } from "@/components/lt/lease-format";
import { TenantFrame, loadTenantFrame } from "../frame";

export const metadata: Metadata = { title: "Tenant leases" };

export default async function TenantLeasesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireStaff();
  if (!can(ctx, "tenants.view") || !can(ctx, "leases.view")) return <NoAccess />;
  const { id } = await params;
  const raw = flatParams(await searchParams);
  const data = await loadTenantFrame(ctx, id);
  const { data: rows, sort, search, stats: _stats, ...info } = await leaseTable(ctx, raw, { tenantId: id });
  void _stats;
  const { deps } = data;
  return (
    <TenantFrame ctx={ctx} data={data} active="leases">
      <LeasesTable
        rows={rows}
        info={info}
        params={{ ...raw, sort, search, per_page: String(info.perPage), page: String(info.page) }}
        filters={[LEASE_STATUS_FILTER]}
        can={{ ...deps.can, create: false }}
        units={deps.units}
        tenants={deps.tenants}
        today={deps.today}
      />
    </TenantFrame>
  );
}
