import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { formatCents } from "@/lib/money";
import { billingLabel } from "@/lib/leases/schedule";
import { NoAccess } from "@/components/shell/no-access";
import { takesLeases, takesStays, UNIT_KIND_LABEL, unitSize } from "@/components/lt/lease-format";
import { addDays, formatISODate, formatRange } from "@/lib/dates";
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
            <Row label="Type">{UNIT_KIND_LABEL[u.kind]}</Row>
            <Row label="Size">{unitSize(u)}</Row>
            <Row label="Floor">{u.floorLabel}</Row>
            <Row label="Max tenants">{u.capacity}</Row>
            <Row label="Whole property">{u.isWholeProperty ? "Yes" : "No"}</Row>
            {takesLeases(u.kind) && <Row label="Asking rent">{u.rate && `${formatCents(u.rate.amountCents)}${billingLabel(u.rate.interval, u.rate.intervalCount)}`}</Row>}
            {u.description && <Row label="Description"><span className="font-normal whitespace-pre-wrap">{u.description}</span></Row>}
            {u.notes && <Row label="Internal notes"><span className="font-normal whitespace-pre-wrap">{u.notes}</span></Row>}
          </dl>
        </section>
        {!takesLeases(u.kind) ? (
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
        {takesLeases(u.kind) && takesStays(u.kind) && data.season && <Seasons season={data.season} />}
      </div>
    </UnitFrame>
  );
}

type Season = NonNullable<Awaited<ReturnType<typeof loadUnitFrame>>["season"]>;

/** A unit that is leased and booked nightly (D-081): where the lease ends and the guest stays begin. */
function Seasons({ season }: { season: Season }) {
  const { lease, stay, today } = season;
  return (
    <section className="overflow-hidden rounded-xl border bg-card shadow-xs lg:col-span-2">
      <div className="flex items-center justify-between gap-4 border-b px-4 py-3">
        <h2 className="text-sm font-semibold">Seasons</h2>
        <div className="flex gap-4 text-sm">
          <Link href="/st/calendar" className="font-medium underline underline-offset-4">Calendar</Link>
          <Link href="/st/listings" className="font-medium underline underline-offset-4">Listings</Link>
        </div>
      </div>
      <div className="grid divide-y sm:grid-cols-2 sm:divide-x sm:divide-y-0">
        <div className="px-4 py-3">
          <p className="text-xs font-medium text-muted-foreground">{lease && lease.startDate <= today ? "Leased now" : "Next lease"}</p>
          {lease ? (
            <>
              <p className="mt-1 text-sm font-medium">
                <Link href={`/lt/leases/${lease.id}`} className="hover:underline">{lease.tenant}</Link>
                <span className="ml-2 font-mono text-xs font-normal text-muted-foreground">{lease.reference}</span>
              </p>
              <p className="text-sm tabular-nums">{formatISODate(lease.startDate)} – {formatISODate(lease.lastDay)}</p>
              <p className="mt-1 text-xs text-muted-foreground">Guests can check in from {formatISODate(lease.lastDay)}.</p>
            </>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">No lease coming up. Every night is open to guests.</p>
          )}
        </div>
        <div className="px-4 py-3">
          <p className="text-xs font-medium text-muted-foreground">Next guest stay</p>
          {stay ? (
            <>
              <p className="mt-1 text-sm font-medium">
                <Link href={`/st/reservations/${stay.id}`} className="hover:underline">{stay.guest}</Link>
                <span className="ml-2 font-mono text-xs font-normal text-muted-foreground">{stay.code}</span>
              </p>
              <p className="text-sm tabular-nums">{formatRange(stay.checkIn, addDays(stay.checkOut, -1))}</p>
              <p className="mt-1 text-xs text-muted-foreground">Checks out {formatISODate(stay.checkOut)}.</p>
            </>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">No stays booked yet.</p>
          )}
        </div>
      </div>
    </section>
  );
}
