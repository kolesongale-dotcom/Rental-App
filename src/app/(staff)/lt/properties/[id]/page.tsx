import type { Metadata } from "next";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { orNotFound } from "@/lib/page-guard";
import { getProperty } from "@/server/portfolio";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { StatusBadge } from "@/components/shared/status-badge";

export const metadata: Metadata = { title: "Property" };

/** Phase 1 placeholder detail (scoped: other properties 404). Full workspace lands in Phase 2. */
export default async function PropertyPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "properties.view")) return <NoAccess />;
  const { id } = await params;
  const property = await orNotFound(getProperty(ctx, id));
  return (
    <>
      <ModuleHeader crumbs={[{ title: "Properties", href: "/lt/properties" }, { title: property.name }]} />
      <div className="workspace-enter flex flex-1 flex-col gap-4 p-4 md:p-6 lg:p-8">
        <div className="space-y-0.5">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{property.name}</h1>
          <p className="text-sm text-muted-foreground">
            {property.address1}, {property.city}, {property.state} {property.zip}
          </p>
        </div>
        <div className="overflow-x-auto rounded-lg border bg-card text-card-foreground shadow-xs">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50 text-left text-muted-foreground">
                <th className="px-4 py-3 font-medium">Unit</th>
                <th className="px-4 py-3 font-medium">Type</th>
                <th className="px-4 py-3 font-medium">Bedrooms</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {property.units.map((u) => (
                <tr key={u.id} className="border-b last:border-0">
                  <td className="px-4 py-3 font-medium">{u.name}</td>
                  <td className="px-4 py-3 text-muted-foreground">{u.kind === "long_term" ? "Long-term" : "Short-term"}</td>
                  <td className="px-4 py-3 tabular-nums text-muted-foreground">{u.bedrooms ?? "—"}</td>
                  <td className="px-4 py-3">
                    <StatusBadge domain="unit" value={u.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
