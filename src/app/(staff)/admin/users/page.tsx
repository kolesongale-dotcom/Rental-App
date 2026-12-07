import type { Metadata } from "next";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { flatParams } from "@/server/table";
import { assignableProperties, listUsers } from "@/server/admin/users";
import { roleOptions } from "@/server/admin/roles";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { UsersTable } from "./users-table";

export const metadata: Metadata = { title: "Users" };

export default async function UsersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "users.view")) return <NoAccess />;
  const raw = flatParams(await searchParams);
  const [result, roles, properties] = await Promise.all([listUsers(ctx, raw), roleOptions(ctx), assignableProperties(ctx)]);
  const { data, params, ...info } = result;
  return (
    <>
      <ModuleHeader crumbs={[{ title: "Users", href: "/admin/users" }]} />
      <UsersTable
        users={data}
        info={info}
        params={{
          search: params.search,
          sort: params.sort.raw,
          per_page: String(params.per_page),
          page: String(params.page),
          status: params.status,
          role: params.role,
        }}
        roles={roles}
        properties={properties}
        currentUserId={ctx.userId}
        can={{
          invite: can(ctx, "users.invite"),
          update: can(ctx, "users.update"),
          disable: can(ctx, "users.disable"),
        }}
      />
    </>
  );
}
