import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { formatCents } from "@/lib/money";
import { billingLabel } from "@/lib/leases/schedule";
import { NoAccess } from "@/components/shell/no-access";
import { unitSize } from "@/components/lt/lease-format";
import { UnitFrame, loadUnitFrame } from "./frame";

export const metadata: Metadata = { title: "Unit" };

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-4 py-2.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium">{children || <span className="font-normal text-muted-foreground">—</span>}</dd>
    </div>
  );
}

// Adapted from OpenKOS (Apache-2.0): unit-overview.
export default async function UnitOverviewPage({ params }: { params: Promise<{ id: string; unitId: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "units.view")) return <NoAccess />;
  const { id, unitId } = await params;
  const data = await loadUnitFrame(ctx, id, unitId);
  const u = data.unit;
  const lease = u.activeLease;
  return (
    <UnitFrame ctx={ctx} data={data} active="overview">
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
          <h2 className="border-b px-4 py-3 text-sm font-semibold">Details</h2>
          <dl className="divide-y">
            <Row label="Type">{u.kind === "short_term" ? "Short-term" : "Long-term"}</Row>
            <Row label="Size">{unitSize(u)}</Row>
            <Row label="Floor">{u.floorLabel}</Row>
            <Row label="Max tenants">{u.capacity}</Row>
            <Row label="Whole property">{u.isWholeProperty ? "Yes" : "No"}</Row>
            {u.kind === "long_term" && <Row label="Asking rent">{u.rate && `${formatCents(u.rate.amountCents)}${billingLabel(u.rate.interval, u.rate.intervalCount)}`}</Row>}
            {u.description && <Row label="Description"><span className="font-normal whitespace-pre-wrap">{u.description}</span></Row>}
            {u.notes && <Row label="Internal notes"><span className="font-normal whitespace-pre-wrap">{u.notes}</span></Row>}
          </dl>
        </section>
        {u.kind === "short_term" ? (
          <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
            <h2 className="border-b px-4 py-3 text-sm font-semibold">Bookings</h2>
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">
              Guests book this unit through its listing.{" "}
              <Link href="/st/listings" className="font-medium text-foreground underline underline-offset-4">
                Go to Listings
              </Link>
            </p>
          </section>
        ) : (
        <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
          <h2 className="border-b px-4 py-3 text-sm font-semibold">Current lease</h2>
          {lease ? (
            <dl className="divide-y">
              <Row label="Lease">
                <Link href={`/lt/leases/${lease.id}`} className="font-mono text-xs hover:underline">
                  {lease.reference}
                </Link>
              </Row>
              {lease.tenants.map((t) => (
                <Row key={t.id} label={t.isPrimary ? "Primary tenant" : "Co-tenant"}>
                  <Link href={`/lt/tenants/${t.id}`} className="hover:underline">
                    {t.name}
                  </Link>
                  {t.phone && <span className="block text-xs font-normal text-muted-foreground">{t.phone}</span>}
                </Row>
              ))}
            </dl>
          ) : (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">Vacant. Use Assign Tenant to start a lease.</p>
          )}
        </section>
        )}
      </div>
    </UnitFrame>
  );
}
