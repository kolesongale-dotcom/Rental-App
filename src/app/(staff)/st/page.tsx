import type { Metadata } from "next";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { selectedPropertyId } from "@/lib/property-filter";
import { listUnits } from "@/server/portfolio";
import { ModuleHeader } from "@/components/shell/page-header";

export const metadata: Metadata = { title: "Today" };

/** Phase 1 placeholder in the Openfront dashboard style. Calendar, reservations and rates land in Phase 3. */
export default async function StTodayPage({ searchParams }: { searchParams: Promise<{ property?: string }> }) {
  const ctx = await requireStaff();
  const propertyId = await selectedPropertyId(ctx, (await searchParams).property);
  const units =
    can(ctx, "units.view") ? await listUnits(ctx, { kind: "short_term", propertyId: propertyId ?? undefined }) : [];
  const properties = new Set(units.map((u) => u.propertyId));
  const tiles = [
    { label: "Properties", value: properties.size },
    { label: "Rentable units", value: units.length },
    { label: "Sleeps", value: units.reduce((n, u) => n + (u.capacity ?? 0), 0) },
    { label: "Arrivals today", value: 0 },
  ];
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Today" }]} />
      <div className="px-4 pt-5 pb-5 md:px-6 md:pt-6">
        <h1 className="text-2xl font-semibold tracking-tight">Today</h1>
        <p className="mt-1.5 max-w-3xl text-sm leading-6 text-muted-foreground">
          A summary of your short-term rentals. Calendar, reservations and rates arrive in a later phase.
        </p>
      </div>
      <div className="px-4 pb-8 md:px-6">
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border shadow-xs lg:grid-cols-4">
          {tiles.map((t) => (
            <div key={t.label} className="bg-card px-4 py-3.5">
              <p className="text-xs font-medium text-muted-foreground">{t.label}</p>
              <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{t.value}</p>
            </div>
          ))}
        </div>
        <section className="mt-6 overflow-hidden rounded-xl border bg-card shadow-xs">
          <div className="border-b px-4 py-3 text-sm font-semibold">Units</div>
          {units.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">No short-term units in your properties.</p>
          ) : (
            <ul className="divide-y">
              {units.map((u) => (
                <li key={u.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                  <span className="text-muted-foreground">{u.property.name}</span>
                  <span className="font-medium">
                    {u.name} · sleeps {u.capacity ?? "—"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
