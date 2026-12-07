import type { Metadata } from "next";
import Link from "next/link";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { listProperties } from "@/server/portfolio";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { EmptyState } from "@/components/shared/empty-state";

export const metadata: Metadata = { title: "Properties" };

const TYPE_LABEL: Record<string, string> = {
  single_family: "Single-family",
  duplex: "Duplex",
  multifamily: "Multifamily",
  condo: "Condo",
  townhouse: "Townhouse",
  other: "Other",
};

/** Phase 1 placeholder list (scoped). The full OpenKOS properties workspace lands in Phase 2. */
export default async function PropertiesPage() {
  const ctx = await requireStaff();
  if (!can(ctx, "properties.view")) return <NoAccess />;
  const properties = await listProperties(ctx);
  return (
    <>
      <ModuleHeader crumbs={[{ title: "Properties", href: "/lt/properties" }]} />
      <div className="workspace-enter flex flex-1 flex-col gap-4 p-4 md:p-6 lg:p-8">
        <div className="space-y-0.5">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Properties</h1>
          <p className="text-sm text-muted-foreground">Properties you have access to</p>
        </div>
        {properties.length === 0 ? (
          <EmptyState message="No properties yet." />
        ) : (
          <div className="overflow-x-auto rounded-lg border bg-card text-card-foreground shadow-xs">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/50 text-left text-muted-foreground">
                  <th className="px-4 py-3 font-medium">Name</th>
                  <th className="px-4 py-3 font-medium">Type</th>
                  <th className="px-4 py-3 font-medium">Address</th>
                  <th className="px-4 py-3 font-medium">Units</th>
                </tr>
              </thead>
              <tbody>
                {properties.map((p) => (
                  <tr key={p.id} className="border-b last:border-0 hover:bg-muted/30">
                    <td className="px-4 py-3 font-medium">
                      <Link href={`/lt/properties/${p.id}`} className="hover:underline">
                        {p.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{TYPE_LABEL[p.type]}</td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {p.address1}, {p.city}, {p.state} {p.zip}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-muted-foreground">{p._count.units}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
