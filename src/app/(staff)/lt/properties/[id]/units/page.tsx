import type { Metadata } from "next";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { flatParams } from "@/server/table";
import { unitTable } from "@/server/portfolio";
import { NoAccess } from "@/components/shell/no-access";
import { leaseSheetDeps } from "../../../lease-deps";
import { PropertyFrame, loadPropertyFrame } from "../frame";
import { UnitsTable } from "./units-table";

export const metadata: Metadata = { title: "Units" };

export default async function PropertyUnitsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireStaff();
  if (!can(ctx, "units.view")) return <NoAccess />;
  const { id } = await params;
  const raw = flatParams(await searchParams);
  const data = await loadPropertyFrame(ctx, id);
  const [{ data: rows, sort, search, ...info }, deps] = await Promise.all([unitTable(ctx, id, raw), leaseSheetDeps(ctx)]);
  const archived = data.property.status === "archived";
  return (
    <PropertyFrame ctx={ctx} data={data} active="units" crumbs={[{ title: "Units" }]}>
      <UnitsTable
        propertyId={id}
        rows={rows}
        info={info}
        params={{ ...raw, sort, search, per_page: String(info.perPage), page: String(info.page) }}
        can={{
          create: can(ctx, "units.create") && !archived,
          update: can(ctx, "units.update"),
          delete: can(ctx, "units.delete"),
          assign: deps.can.create && !archived,
        }}
        units={deps.units}
        tenants={deps.tenants}
        today={deps.today}
      />
    </PropertyFrame>
  );
}
