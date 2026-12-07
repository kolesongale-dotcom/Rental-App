import "server-only";
import type { ReactNode } from "react";
import { can } from "@/lib/permissions/authorize";
import type { StaffContext } from "@/lib/permissions/context";
import { orNotFound } from "@/lib/page-guard";
import { getPropertyWorkspace } from "@/server/portfolio";
import { ModuleHeader, type Crumb } from "@/components/shell/page-header";
import { EntityWorkspaceLayout, WorkspaceTabs } from "@/components/shared/entity-workspace-layout";
import { StatusBadge } from "@/components/shared/status-badge";
import { PropertyActions } from "./property-actions";

export async function loadPropertyFrame(ctx: StaffContext, id: string) {
  return orNotFound(getPropertyWorkspace(ctx, id));
}

// Adapted from OpenKOS (Apache-2.0): property workspace (Overview, Units, Leases; Inspections and Documents come later).
export function PropertyFrame({
  ctx,
  data,
  active,
  crumbs = [],
  children,
}: {
  ctx: StaffContext;
  data: Awaited<ReturnType<typeof loadPropertyFrame>>;
  active: "overview" | "units" | "leases" | "documents";
  crumbs?: Crumb[];
  children: ReactNode;
}) {
  const p = data.property;
  const base = `/lt/properties/${p.id}`;
  const archived = p.status === "archived";
  return (
    <>
      <ModuleHeader crumbs={[{ title: "Properties", href: "/lt/properties" }, { title: p.name, href: base }, ...crumbs]} />
      <EntityWorkspaceLayout
        title={p.name}
        subtitle={`${p.address1}${p.address2 ? `, ${p.address2}` : ""}, ${p.city}, ${p.state} ${p.zip}`}
        backHref="/lt/properties"
        backLabel="Back to properties"
        badges={<StatusBadge domain="property" value={archived ? "archived" : "active"} />}
        actions={
          <PropertyActions
            archived={archived}
            property={{
              id: p.id,
              name: p.name,
              type: p.type,
              address1: p.address1,
              address2: p.address2,
              city: p.city,
              state: p.state,
              zip: p.zip,
              phone: p.phone,
              notes: p.notes,
            }}
            can={{ update: can(ctx, "properties.update"), archive: can(ctx, "properties.delete") }}
          />
        }
      >
        <WorkspaceTabs
          active={active}
          tabs={[
            { key: "overview", label: "Overview", href: base },
            ...(can(ctx, "units.view") ? [{ key: "units", label: "Units", href: `${base}/units` }] : []),
            ...(can(ctx, "leases.view") ? [{ key: "leases", label: "Leases", href: `${base}/leases` }] : []),
            { key: "documents", label: "Documents", href: `${base}/documents` },
          ]}
        />
        {children}
      </EntityWorkspaceLayout>
    </>
  );
}
