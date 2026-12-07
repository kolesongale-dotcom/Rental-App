import "server-only";
import type { ReactNode } from "react";
import { can } from "@/lib/permissions/authorize";
import type { StaffContext } from "@/lib/permissions/context";
import { orNotFound } from "@/lib/page-guard";
import { getTenant } from "@/server/lt/tenants";
import { ModuleHeader } from "@/components/shell/page-header";
import { EntityWorkspaceLayout, WorkspaceTabs } from "@/components/shared/entity-workspace-layout";
import { StatusBadge } from "@/components/shared/status-badge";
import { leaseSheetDeps } from "../../lease-deps";
import { TenantActions } from "./tenant-actions";

export async function loadTenantFrame(ctx: StaffContext, id: string) {
  const [tenant, deps] = await Promise.all([orNotFound(getTenant(ctx, id)), leaseSheetDeps(ctx)]);
  return { tenant, deps };
}

// Adapted from OpenKOS (Apache-2.0): tenant workspace (Overview, Leases; Documents come later).
export function TenantFrame({ ctx, data, active, children }: { ctx: StaffContext; data: Awaited<ReturnType<typeof loadTenantFrame>>; active: "overview" | "leases" | "documents"; children: ReactNode }) {
  const { tenant, deps } = data;
  const base = `/lt/tenants/${tenant.id}`;
  return (
    <>
      <ModuleHeader crumbs={[{ title: "Tenants", href: "/lt/tenants" }, { title: tenant.name }]} />
      <EntityWorkspaceLayout
        title={tenant.name}
        subtitle={tenant.activeLease ? `${tenant.activeLease.property.name} · ${tenant.activeLease.unit.name}` : "No active lease"}
        backHref="/lt/tenants"
        backLabel="Back to tenants"
        badges={<StatusBadge domain="tenant" value={tenant.status} />}
        actions={
          <TenantActions
            tenant={tenant}
            units={deps.units}
            today={deps.today}
            can={{ update: can(ctx, "tenants.update"), archive: can(ctx, "tenants.delete"), assign: deps.can.create }}
          />
        }
      >
        <WorkspaceTabs
          active={active}
          tabs={[
            { key: "overview", label: "Overview", href: base },
            ...(can(ctx, "leases.view") ? [{ key: "leases", label: "Leases", href: `${base}/leases` }] : []),
            { key: "documents", label: "Documents", href: `${base}/documents` },
          ]}
        />
        {children}
      </EntityWorkspaceLayout>
    </>
  );
}
