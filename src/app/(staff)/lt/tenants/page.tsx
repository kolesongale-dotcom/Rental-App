import type { Metadata } from "next";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { flatParams } from "@/server/table";
import { tenantTable } from "@/server/lt/tenants";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { leaseSheetDeps } from "../lease-deps";
import { TenantsTable } from "./tenants-table";

export const metadata: Metadata = { title: "Tenants" };

export default async function TenantsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "tenants.view")) return <NoAccess />;
  const raw = flatParams(await searchParams);
  const [{ data, sort, search, ...info }, deps] = await Promise.all([tenantTable(ctx, raw), leaseSheetDeps(ctx)]);
  return (
    <>
      <ModuleHeader crumbs={[{ title: "Tenants", href: "/lt/tenants" }]} />
      <TenantsTable
        rows={data}
        info={info}
        params={{ ...raw, sort, search, per_page: String(info.perPage), page: String(info.page) }}
        can={{ create: can(ctx, "tenants.create"), update: can(ctx, "tenants.update"), archive: can(ctx, "tenants.delete"), assign: deps.can.create }}
        units={deps.units}
        tenants={deps.tenants}
        today={deps.today}
      />
    </>
  );
}
