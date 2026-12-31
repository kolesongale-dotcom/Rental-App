import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { PERMISSION_GROUPS } from "@/lib/permissions/catalog";
import { orNotFound } from "@/lib/page-guard";
import { getRole, ROLE_COLORS } from "@/server/admin/roles";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { Heading } from "@/components/shared/heading";
import { RoleForm } from "../../role-form";

export const metadata: Metadata = { title: "Edit Role" };

export default async function EditRolePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "roles.manage")) return <NoAccess />;
  const { id } = await params;
  const role = await orNotFound(getRole(ctx, id));
  if (role.isSystem) redirect(`/admin/roles/${role.id}`);
  return (
    <>
      <ModuleHeader onPhone crumbs={[{ title: "Roles & Permissions", href: "/admin/roles" }, { title: role.name, href: `/admin/roles/${role.id}` }, { title: "Edit" }]} />
      <div className="workspace-enter flex h-full flex-1 flex-col gap-4 rounded-xl p-4">
        <Heading title={`Edit ${role.name}`} description="Update this role's details and permissions" />
        <RoleForm role={role} groups={PERMISSION_GROUPS} colors={ROLE_COLORS} grantable={[...ctx.permissions]} />
      </div>
    </>
  );
}
