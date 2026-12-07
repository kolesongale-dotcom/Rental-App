import type { Metadata } from "next";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { flatParams } from "@/server/table";
import { leaseTable } from "@/server/lt/leases";
import { NoAccess } from "@/components/shell/no-access";
import { LeasesTable } from "@/components/lt/leases-table";
import { LEASE_STATUS_FILTER } from "@/components/lt/lease-format";
import { UnitFrame, loadUnitFrame } from "../frame";

export const metadata: Metadata = { title: "Lease history" };

export default async function UnitLeasesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; unitId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireStaff();
  if (!can(ctx, "units.view") || !can(ctx, "leases.view")) return <NoAccess />;
  const { id, unitId } = await params;
  const raw = flatParams(await searchParams);
  const data = await loadUnitFrame(ctx, id, unitId);
  const { data: rows, sort, search, stats: _stats, ...info } = await leaseTable(ctx, raw, { propertyId: id, unitId });
  void _stats;
  const { deps } = data;
  return (
    <UnitFrame ctx={ctx} data={data} active="leases">
      <LeasesTable
        rows={rows}
        info={info}
        params={{ ...raw, sort, search, per_page: String(info.perPage), page: String(info.page) }}
        filters={[LEASE_STATUS_FILTER]}
        {...deps}
        can={{ ...deps.can, create: false }}
      />
    </UnitFrame>
  );
}
