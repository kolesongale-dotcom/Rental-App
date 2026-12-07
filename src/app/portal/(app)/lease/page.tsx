import type { Metadata } from "next";
import { requireTenant } from "@/lib/auth/tenant-session";
import { formatISODate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { portalLeases } from "@/server/portal/data";
import { StatusBadge } from "@/components/shared/status-badge";
import { dueDayText } from "@/components/lt/lease-format";

export const metadata: Metadata = { title: "Lease" };

// Adapted from OpenKOS (Apache-2.0): tenant portal lease page.
export default async function PortalLeasePage() {
  const t = await requireTenant();
  const leases = await portalLeases(t);
  return (
    <>
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Lease</h1>
        <p className="text-sm text-muted-foreground">The terms of your rental. The signed copy is under Documents if your landlord shared it.</p>
      </div>
      {leases.length === 0 && <p className="text-sm text-muted-foreground">No lease on file.</p>}
      {leases.map((l) => {
        const a = l.property;
        return (
          <section key={l.id} className="rounded-xl border bg-card p-4 shadow-2xs">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">
                {a.name} · {l.unit.name}
              </h2>
              <StatusBadge domain="lease" value={l.status} />
            </div>
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              {[
                ["Address", [a.address1, a.address2, `${a.city}, ${a.state} ${a.zip}`].filter(Boolean).join(", ")],
                ["Lease number", l.reference],
                ["Starts", formatISODate(l.startDate)],
                ["Ends", l.endDate ? formatISODate(l.endDate) : "Month to month"],
                ["Rent", formatCents(l.rentCents)],
                ["Due", dueDayText(l)],
                ["Security deposit", formatCents(l.depositCents)],
                ["On the lease", l.tenants.map((x) => x.name).join(", ")],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs text-muted-foreground">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </section>
        );
      })}
    </>
  );
}
