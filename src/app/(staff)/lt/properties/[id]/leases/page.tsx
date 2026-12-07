import type { Metadata } from "next";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { flatParams } from "@/server/table";
import { leaseTable } from "@/server/lt/leases";
import { NoAccess } from "@/components/shell/no-access";
import { LeasesTable } from "@/components/lt/leases-table";
import { leaseSheetDeps } from "../../../lease-deps";
import { PropertyFrame, loadPropertyFrame } from "../frame";

export const metadata: Metadata = { title: "Property leases" };

export default async function PropertyLeasesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireStaff();
  if (!can(ctx, "leases.view")) return <NoAccess />;
  const { id } = await params;
  const raw = flatParams(await searchParams);
  const data = await loadPropertyFrame(ctx, id);
  const [{ data: rows, sort, search, stats: _stats, ...info }, deps] = await Promise.all([leaseTable(ctx, raw, { propertyId: id }), leaseSheetDeps(ctx)]);
  void _stats;
  return (
    <PropertyFrame ctx={ctx} data={data} active="leases" crumbs={[{ title: "Leases" }]}>
      <LeasesTable
        rows={rows}
        info={info}
        params={{ ...raw, sort, search, per_page: String(info.perPage), page: String(info.page) }}
        {...deps}
        can={{ ...deps.can, create: deps.can.create && data.property.status !== "archived" }}
      />
    </PropertyFrame>
  );
}
