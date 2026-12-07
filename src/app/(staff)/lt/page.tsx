import type { Metadata } from "next";
import Link from "next/link";
import { Building2, DoorOpen, Home, KeyRound } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { selectedPropertyId } from "@/lib/property-filter";
import { listProperties, listUnits } from "@/server/portfolio";
import { ModuleHeader } from "@/components/shell/page-header";

export const metadata: Metadata = { title: "Long-Term Dashboard" };

function Metric({ label, value, icon: Icon, tone }: { label: string; value: number; icon: typeof Home; tone: "blue" | "green" | "amber" | "purple" }) {
  const toneClass = {
    blue: "bg-surface-blue-icon text-surface-blue-foreground",
    green: "bg-surface-green-icon text-surface-green-foreground",
    amber: "bg-surface-amber-icon text-surface-amber-foreground",
    purple: "bg-surface-purple-icon text-surface-purple-foreground",
  }[tone];
  return (
    <div className="rounded-xl border bg-card p-4 shadow-2xs">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">{label}</p>
        <span className={`flex size-8 items-center justify-center rounded-lg ${toneClass}`} aria-hidden>
          <Icon className="size-4" />
        </span>
      </div>
      <p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

export default async function LtDashboardPage({ searchParams }: { searchParams: Promise<{ property?: string }> }) {
  const ctx = await requireStaff();
  const propertyId = await selectedPropertyId(ctx, (await searchParams).property);
  const canSeeUnits = can(ctx, "units.view") && can(ctx, "properties.view");
  const units = canSeeUnits ? await listUnits(ctx, { kind: "long_term", propertyId: propertyId ?? undefined }) : [];
  const properties = can(ctx, "properties.view") ? await listProperties(ctx) : [];
  const ltPropertyIds = new Set(units.map((u) => u.propertyId));

  return (
    <>
      <ModuleHeader crumbs={[{ title: "Dashboard" }]} />
      <div className="workspace-enter flex flex-1 flex-col gap-6 p-4 md:p-6 lg:p-8">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            {propertyId ? properties.find((p) => p.id === propertyId)?.name : "All your long-term properties"}
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Metric label="Properties" value={propertyId ? 1 : ltPropertyIds.size} icon={Building2} tone="blue" />
          <Metric label="Units" value={units.length} icon={DoorOpen} tone="purple" />
          <Metric label="Occupied" value={units.filter((u) => u.status === "occupied").length} icon={KeyRound} tone="green" />
          <Metric label="Available" value={units.filter((u) => u.status === "available").length} icon={Home} tone="amber" />
        </div>
        <div className="rounded-xl border bg-card p-6 text-sm text-muted-foreground shadow-2xs">
          Rent, leases, tenants and maintenance arrive in the next phase.{" "}
          {can(ctx, "properties.view") && (
            <Link href="/lt/properties" className="font-medium text-primary underline-offset-4 hover:underline">
              View properties
            </Link>
          )}
        </div>
      </div>
    </>
  );
}
