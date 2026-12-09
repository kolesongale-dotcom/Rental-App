import "server-only";
import type { ReactNode } from "react";
import { can } from "@/lib/permissions/authorize";
import type { StaffContext } from "@/lib/permissions/context";
import { orNotFound } from "@/lib/page-guard";
import { getUnitWorkspace } from "@/server/portfolio";
import { ModuleHeader } from "@/components/shell/page-header";
import { EntityWorkspaceLayout, WorkspaceTabs } from "@/components/shared/entity-workspace-layout";
import { StatusBadge } from "@/components/shared/status-badge";
import { leaseSheetDeps } from "../../../../lease-deps";
import { UnitActions } from "./unit-actions";
import { takesLeases, takesStays } from "@/components/lt/lease-format";

export async function loadUnitFrame(ctx: StaffContext, propertyId: string, unitId: string) {
  const [ws, deps] = await Promise.all([orNotFound(getUnitWorkspace(ctx, propertyId, unitId)), leaseSheetDeps(ctx)]);
  return { ...ws, deps };
}

// Adapted from OpenKOS (Apache-2.0): unit workspace (Overview, Rates, Lease History; Maintenance and Inspections come later).
export function UnitFrame({ ctx, data, active, children }: { ctx: StaffContext; data: Awaited<ReturnType<typeof loadUnitFrame>>; active: "overview" | "rates" | "leases" | "booking" | "prices"; children: ReactNode }) {
  const { property, unit, deps } = data;
  const propertyHref = `/lt/properties/${property.id}`;
  const base = `${propertyHref}/units/${unit.id}`;
  const archived = property.status === "archived";
  return (
    <>
      <ModuleHeader
        crumbs={[
          { title: "Properties", href: "/lt/properties" },
          { title: property.name, href: propertyHref },
          { title: "Units", href: `${propertyHref}/units` },
          { title: unit.name },
        ]}
      />
      <EntityWorkspaceLayout
        title={unit.name}
        subtitle={property.name}
        backHref={`${propertyHref}/units`}
        backLabel={`Back to ${property.name}`}
        badges={<StatusBadge domain="unit" value={unit.status} />}
        actions={
          <UnitActions
            propertyId={property.id}
            unit={unit}
            units={deps.units}
            tenants={deps.tenants}
            today={deps.today}
            can={{ update: can(ctx, "units.update"), assign: deps.can.create && !archived && takesLeases(unit.kind) }}
          />
        }
      >
        <WorkspaceTabs
          active={active}
          tabs={[
            { key: "overview", label: "Overview", href: base },
            // Short-term units are priced and booked through their listing, not rates and leases. "Both" units have all of it.
            ...(takesLeases(unit.kind) ? [{ key: "rates", label: "Rates", href: `${base}/rates` }] : []),
            ...(takesLeases(unit.kind) && can(ctx, "leases.view") ? [{ key: "leases", label: "Lease History", href: `${base}/leases` }] : []),
            ...(takesStays(unit.kind) && can(ctx, "listings.view") ? [{ key: "booking", label: "Booking Site", href: `${base}/booking` }] : []),
            ...(takesStays(unit.kind) && can(ctx, "rates.view") ? [{ key: "prices", label: "Prices", href: `${base}/prices` }] : []),
          ]}
        />
        {children}
      </EntityWorkspaceLayout>
    </>
  );
}
