import type { Metadata } from "next";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { flatParams } from "@/server/table";
import { listRoles } from "@/server/admin/roles";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { RolesTable } from "./roles-table";

export const metadata: Metadata = { title: "Roles & Permissions" };

const STATUS: Record<string, string> = { created: "Role created.", updated: "Role saved." };

export default async function RolesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "roles.manage")) return <NoAccess />;
  const raw = flatParams(await searchParams);
  const { data, params, ...info } = await listRoles(ctx, raw);
  return (
    <>
      <ModuleHeader crumbs={[{ title: "Roles & Permissions", href: "/admin/roles" }]} />
      <RolesTable
        roles={data}
        info={info}
        flash={raw.status ? STATUS[raw.status] : undefined}
        params={{ search: params.search, sort: params.sort.raw, per_page: String(params.per_page), page: String(params.page), status: params.status }}
      />
    </>
  );
}
