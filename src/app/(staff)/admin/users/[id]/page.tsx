import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { orNotFound } from "@/lib/page-guard";
import { assignableProperties, getUser } from "@/server/admin/users";
import { roleOptions } from "@/server/admin/roles";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { EntityWorkspaceLayout, WorkspaceTabs } from "@/components/shared/entity-workspace-layout";
import { StatusBadge } from "@/components/shared/status-badge";
import { formatDate, formatDateTime } from "@/components/shared/format";
import { UserWorkspaceActions } from "./user-actions";

export const metadata: Metadata = { title: "User" };

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-sm font-medium">{value || "—"}</p>
    </div>
  );
}

// Adapted from OpenKOS (Apache-2.0): user workspace.
export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "users.view")) return <NoAccess />;
  const { id } = await params;
  const user = await orNotFound(getUser(ctx, id));
  const permissions = { invite: can(ctx, "users.invite"), update: can(ctx, "users.update"), disable: can(ctx, "users.disable") };
  const [roles, properties] = permissions.update ? await Promise.all([roleOptions(ctx), assignableProperties(ctx)]) : [[], []];

  return (
    <>
      <ModuleHeader crumbs={[{ title: "Users", href: "/admin/users" }, { title: user.name }]} />
      <EntityWorkspaceLayout
        title={user.name}
        subtitle={user.email}
        backHref="/admin/users"
        backLabel="All users"
        actions={
          <UserWorkspaceActions user={user} can={permissions} roles={roles} properties={properties} isSelf={user.id === ctx.userId} />
        }
      >
        <WorkspaceTabs active="overview" tabs={[{ key: "overview", label: "Overview", href: `/admin/users/${user.id}` }]} />
        <div className="space-y-6">
          <div className="flex flex-wrap gap-2">
            <StatusBadge domain="user" value={user.status} />
            {user.role && <Badge variant="secondary">{user.role.name}</Badge>}
          </div>
          <div className="grid grid-cols-2 gap-4 rounded-lg border p-4 md:grid-cols-3">
            <Field label="Last login" value={user.lastLoginAt ? formatDateTime(user.lastLoginAt) : "Never"} />
            <Field label="Phone" value={user.phone ?? ""} />
            <Field label="Added" value={formatDate(user.createdAt)} />
          </div>
          <div>
            <p className="mb-2 text-xs text-muted-foreground">Assigned properties</p>
            {user.role?.allProperties ? (
              <p className="text-sm text-muted-foreground">All properties</p>
            ) : user.properties.length === 0 ? (
              <p className="text-sm text-muted-foreground">No properties assigned.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {user.properties.map((p) => (
                  <Badge key={p.id} variant="outline">
                    {p.name}
                  </Badge>
                ))}
              </div>
            )}
          </div>
        </div>
      </EntityWorkspaceLayout>
    </>
  );
}
