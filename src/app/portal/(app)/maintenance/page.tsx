import type { Metadata } from "next";
import Link from "next/link";
import { requireTenant } from "@/lib/auth/tenant-session";
import { portalHome, portalTickets } from "@/server/portal/data";
import { StatusBadge } from "@/components/shared/status-badge";
import { formatDate } from "@/components/shared/format";
import { RepairRequestButton } from "@/components/portal/sheets";

export const metadata: Metadata = { title: "Repairs" };

// Adapted from OpenKOS (Apache-2.0): tenant portal maintenance tickets.
export default async function PortalRepairsPage() {
  const t = await requireTenant();
  const [tickets, home] = await Promise.all([portalTickets(t), portalHome(t)]);
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Repairs</h1>
          <p className="text-sm text-muted-foreground">Requests you sent and work on your home.</p>
        </div>
        <RepairRequestButton leases={home.leases.map((l) => ({ id: l.id, label: `${l.property} · ${l.unit}` }))} />
      </div>
      <section className="rounded-xl border bg-card shadow-2xs">
        {tickets.length ? (
          <ul className="divide-y">
            {tickets.map((x) => (
              <li key={x.id}>
                <Link href={`/portal/maintenance/${x.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-accent/40">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{x.title}</span>
                    <span className="block text-xs text-muted-foreground">
                      {x.reference} · sent {formatDate(x.createdAt)}
                      {x.resolvedAt ? ` · fixed ${formatDate(x.resolvedAt)}` : ""}
                    </span>
                  </span>
                  <StatusBadge domain="ticket" value={x.status} />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-6 text-sm text-muted-foreground">No repair requests yet.</p>
        )}
      </section>
    </>
  );
}
