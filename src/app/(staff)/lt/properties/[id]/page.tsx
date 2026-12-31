import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Building2, DoorOpen, Percent, Users } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { NoAccess } from "@/components/shell/no-access";
import { StatCards } from "@/components/shared/stat-cards";
import { StatusBadge } from "@/components/shared/status-badge";
import { PROPERTY_TYPE_LABELS } from "@/components/lt/lease-format";
import { PropertyFrame, loadPropertyFrame } from "./frame";

export const metadata: Metadata = { title: "Property" };

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-4 py-2.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium">{children || <span className="font-normal text-muted-foreground">—</span>}</dd>
    </div>
  );
}

// Adapted from OpenKOS (Apache-2.0): property-overview.
export default async function PropertyOverviewPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "properties.view")) return <NoAccess />;
  const { id } = await params;
  const data = await loadPropertyFrame(ctx, id);
  const { property: p, stats } = data;
  const lt = p.units.filter((u) => u.kind !== "short_term");
  return (
    <PropertyFrame ctx={ctx} data={data} active="overview">
      <div className="space-y-6">
        <StatCards
          stats={[
            { label: "Units", value: stats.units, icon: Building2 },
            { label: "Occupied", value: stats.occupied, icon: DoorOpen },
            { label: "Occupancy", value: stats.units ? `${Math.round((stats.occupied / stats.units) * 100)}%` : "—", icon: Percent },
            { label: "Tenants", value: stats.tenants, icon: Users },
          ]}
        />
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
            <h2 className="border-b px-4 py-3 text-sm font-semibold">Details</h2>
            <dl className="divide-y">
              <Row label="Type">{PROPERTY_TYPE_LABELS[p.type] ?? p.type}</Row>
              <Row label="Address">
                {p.address1}
                {p.address2 && <span className="block">{p.address2}</span>}
                <span className="block">
                  {p.city}, {p.state} {p.zip}
                </span>
              </Row>
              <Row label="Phone">{p.phone}</Row>
              <Row label="Notes">{p.notes && <span className="font-normal whitespace-pre-wrap">{p.notes}</span>}</Row>
            </dl>
          </section>
          <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
            <header className="flex items-center justify-between border-b px-4 py-3">
              <h2 className="text-sm font-semibold">Units</h2>
              {can(ctx, "units.view") && (
                <Link href={`/lt/properties/${p.id}/units`} className="tap text-xs text-muted-foreground hover:text-foreground">
                  View all
                </Link>
              )}
            </header>
            {lt.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-muted-foreground">No long-term units yet.</p>
            ) : (
              <ul className="divide-y">
                {lt.slice(0, 8).map((u) => (
                  <li key={u.id}>
                    <Link href={`/lt/properties/${p.id}/units/${u.id}`} className="flex items-center justify-between gap-4 px-4 py-2.5 text-sm hover:bg-muted/40">
                      <span className="font-medium">{u.name}</span>
                      <StatusBadge domain="unit" value={u.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </PropertyFrame>
  );
}
