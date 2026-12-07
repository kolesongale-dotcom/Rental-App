import type { Metadata } from "next";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { flatParams } from "@/server/table";
import { propertyTable } from "@/server/portfolio";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { PropertiesTable } from "./properties-table";

export const metadata: Metadata = { title: "Properties" };

export default async function PropertiesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "properties.view")) return <NoAccess />;
  const raw = flatParams(await searchParams);
  const { data, sort, search, ...info } = await propertyTable(ctx, raw);
  return (
    <>
      <ModuleHeader crumbs={[{ title: "Properties", href: "/lt/properties" }]} />
      <PropertiesTable
        rows={data}
        info={info}
        params={{ ...raw, sort, search, per_page: String(info.perPage), page: String(info.page) }}
        can={{
          create: can(ctx, "properties.create") && ctx.propertyScope.all,
          update: can(ctx, "properties.update"),
          archive: can(ctx, "properties.delete"),
        }}
      />
    </>
  );
}
