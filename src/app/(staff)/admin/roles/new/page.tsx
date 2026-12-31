import type { Metadata } from "next";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { PERMISSION_GROUPS, ROLE_TEMPLATES } from "@/lib/permissions/catalog";
import { ROLE_COLORS } from "@/server/admin/roles";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { Heading } from "@/components/shared/heading";
import { RoleForm } from "../role-form";

export const metadata: Metadata = { title: "Create Role" };

export default async function NewRolePage() {
  const ctx = await requireStaff();
  if (!can(ctx, "roles.manage")) return <NoAccess />;
  return (
    <>
      <ModuleHeader onPhone crumbs={[{ title: "Roles & Permissions", href: "/admin/roles" }, { title: "Create Role" }]} />
      <div className="workspace-enter flex h-full flex-1 flex-col gap-4 rounded-xl p-4">
        <Heading title="Create Role" description="Define a new custom role and its permissions" />
        <RoleForm groups={PERMISSION_GROUPS} colors={ROLE_COLORS} templates={ROLE_TEMPLATES} grantable={[...ctx.permissions]} />
      </div>
    </>
  );
}
