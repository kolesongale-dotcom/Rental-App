import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { PERMISSION_GROUPS } from "@/lib/permissions/catalog";
import { orNotFound } from "@/lib/page-guard";
import { getRole } from "@/server/admin/roles";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { EntityWorkspaceLayout, WorkspaceTabs } from "@/components/shared/entity-workspace-layout";
import { StatusBadge } from "@/components/shared/status-badge";

export const metadata: Metadata = { title: "Role" };

// Adapted from OpenKOS (Apache-2.0): role workspace.
export default async function RolePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "roles.manage")) return <NoAccess />;
  const { id } = await params;
  const role = await orNotFound(getRole(ctx, id));
  const granted = new Set(role.permissions);
  return (
    <>
      <ModuleHeader crumbs={[{ title: "Roles & Permissions", href: "/admin/roles" }, { title: role.name }]} />
      <EntityWorkspaceLayout
        title={role.name}
        subtitle={role.description ?? undefined}
        backHref="/admin/roles"
        backLabel="All roles"
        actions={
          !role.isSystem && (
            <Button size="sm" asChild>
              <Link href={`/admin/roles/${role.id}/edit`}>Edit role</Link>
            </Button>
          )
        }
      >
        <WorkspaceTabs active="overview" tabs={[{ key: "overview", label: "Overview", href: `/admin/roles/${role.id}` }]} />
        <div className="space-y-6">
          <div className="flex flex-wrap gap-2">
            <StatusBadge domain="role" value={role.isActive ? "active" : "disabled"} />
            {role.isSystem && <Badge variant="secondary">System role</Badge>}
            <Badge variant="outline">
              {role.users.length} {role.users.length === 1 ? "user" : "users"}
            </Badge>
          </div>
          <div>
            <p className="mb-2 text-xs text-muted-foreground">Permissions ({role.permissions.length})</p>
            {role.permissions.length === 0 ? (
              <p className="text-sm text-muted-foreground">No permissions granted.</p>
            ) : (
              <div className="space-y-4">
                {PERMISSION_GROUPS.map((g) => {
                  const items = g.permissions.filter((p) => granted.has(p.key));
                  if (!items.length) return null;
                  return (
                    <div key={g.key}>
                      <p className="mb-1.5 text-xs font-medium tracking-wider text-muted-foreground uppercase">{g.label}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {items.map((p) => (
                          <Badge key={p.key} variant="outline" className="font-mono text-xs" title={p.label}>
                            {p.key}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <div>
            <p className="mb-2 text-xs text-muted-foreground">Users with this role</p>
            {role.users.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nobody has this role yet.</p>
            ) : (
              <ul className="divide-y rounded-lg border bg-card">
                {role.users.map((u) => (
                  <li key={u.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                    <Link href={`/admin/users/${u.id}`} className="font-medium hover:underline">
                      {u.name}
                    </Link>
                    <span className="text-muted-foreground">{u.email}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </EntityWorkspaceLayout>
    </>
  );
}
