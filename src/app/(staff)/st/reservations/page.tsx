import type { Metadata } from "next";
import Link from "next/link";
import { AlertCircle, BedDouble, CircleDollarSign, LogIn, MessageSquare, Plus } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { selectedPropertyId } from "@/lib/property-filter";
import { addDays, formatRange } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { guestCountText, PAYMENT_STATE_LABELS, RESERVATION_STATUS_LABELS } from "@/lib/stays/reservation";
import { reservationTable } from "@/server/st/reservations";
import { Button } from "@/components/ui/button";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { DataTable, ListSection, listHref, type Column } from "@/components/st/list";
import { EmptyState, Muted, PageBody, PageHeader, plural, RowLink, StatTiles, StatusBadge, SubLine, toneText } from "@/components/st/ui";

export const metadata: Metadata = { title: "Reservations" };
const BASE = "/st/reservations";
type Row = Awaited<ReturnType<typeof reservationTable>>["page"]["rows"][number];

const stayDates = (r: { checkIn: string; checkOut: string }) => formatRange(r.checkIn, r.checkOut);

// Adapted from Openfront Rental (MIT): reservations workspace.
export default async function ReservationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "reservations.view")) return <NoAccess />;
  const sp = await searchParams;
  const propertyId = await selectedPropertyId(ctx, typeof sp.property === "string" ? sp.property : null);
  const t = await reservationTable(ctx, sp, propertyId);
  const when = (r: Row) =>
    r.status === "confirmed" && r.checkIn === t.today ? "Arrives today" : r.checkOut === t.today && (r.status === "in_stay" || r.status === "confirmed") ? "Leaves today" : r.status === "confirmed" && r.checkIn === addDays(t.today, 1) ? "Arrives tomorrow" : null;
  const columns: Column<Row>[] = [
    {
      id: "guest",
      header: "Guest",
      cell: (r) => (
        <div className="max-w-xs min-w-0">
          <div className="flex min-w-0 items-center gap-2">
            <RowLink href={`${BASE}/${r.id}`} className="truncate">{r.guest.name}</RowLink>
            {r.unread && <MessageSquare className="size-3.5 shrink-0 text-sky-600" aria-label="Unread message" />}
          </div>
          <SubLine><span className="font-mono">{r.code}</span> · {guestCountText(r)}</SubLine>
          <SubLine mobileOnly="md">{r.listing.title} · {stayDates(r)}</SubLine>
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      cell: (r) => (
        <div>
          <StatusBadge status={r.status} label={RESERVATION_STATUS_LABELS[r.status]} />
          {r.attention.length > 0 ? <SubLine className={toneText.warning}>{r.attention[0]}</SubLine> : when(r) && <SubLine>{when(r)}</SubLine>}
        </div>
      ),
    },
    { id: "stay", header: "Stay", hideBelow: "md", cell: (r) => <div><span className="whitespace-nowrap">{stayDates(r)}</span><SubLine>{plural(r.nights, "night")}</SubLine></div> },
    { id: "listing", header: "Listing", hideBelow: "lg", cell: (r) => <div className="max-w-[14rem]"><span className="block truncate">{r.listing.title}</span><SubLine>{r.property.name}</SubLine></div> },
    {
      id: "money",
      header: "Total",
      align: "right",
      cell: (r) => (
        <div>
          <span className="font-medium">{formatCents(r.totalCents)}</span>
          <SubLine className={r.paymentState === "paid" ? undefined : r.status === "cancelled" || r.status === "declined" ? undefined : toneText.warning}>
            {r.paymentState === "partial" ? `${formatCents(r.balanceCents)} owed` : PAYMENT_STATE_LABELS[r.paymentState]}
          </SubLine>
        </div>
      ),
    },
    { id: "source", header: "Booked", hideBelow: "xl", cell: (r) => <Muted>{r.source === "direct" ? "Online" : "By staff"}</Muted> },
  ];
  const newButton = can(ctx, "reservations.manage") ? (
    <Button asChild size="sm">
      <Link href={`${BASE}/new`}><Plus aria-hidden /> New reservation</Link>
    </Button>
  ) : null;
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Reservations" }]} />
      <PageHeader title="Reservations" description="Every stay: requests to answer, arrivals and departures, and what guests still owe." actions={newButton} />
      <PageBody>
        <StatTiles
          items={[
            { label: "Arriving today", value: t.stats.arrivals, hint: `${plural(t.stats.departures, "departure")} today`, icon: LogIn },
            { label: "Checked in", value: t.stats.inStay, hint: "staying now", icon: BedDouble, href: listHref(BASE, { view: "in_stay" }), active: t.view === "in_stay" },
            { label: "Requests", value: t.stats.requests, hint: "waiting for your answer", tone: t.stats.requests ? "warning" : undefined, icon: AlertCircle, href: listHref(BASE, { view: "requests" }), active: t.view === "requests" },
            { label: "Still owed", value: formatCents(t.stats.owedCents), hint: plural(t.stats.owedCount, "stay"), tone: t.stats.owedCents ? "warning" : "success", icon: CircleDollarSign, href: listHref(BASE, { view: "attention" }), active: t.view === "attention" },
          ]}
        />
        <ListSection
          base={BASE}
          view={t.view}
          q={t.q}
          placeholder="Search guest, code, email or listing"
          noun={{ one: "reservation", many: "reservations" }}
          total={t.total}
          visible={t.matching}
          page={t.page}
          tabs={[
            { id: "upcoming", label: "Upcoming", count: t.counts.upcoming },
            { id: "attention", label: "Needs attention", count: t.counts.attention, tone: "warning" },
            { id: "requests", label: "Requests", count: t.counts.requests },
            { id: "in_stay", label: "Checked in", count: t.counts.in_stay },
            { id: "past", label: "Past", count: t.counts.past },
            { id: "cancelled", label: "Cancelled", count: t.counts.cancelled },
            { id: "all", label: "All", count: t.counts.all },
          ]}
          empty={<EmptyState icon={BedDouble} title="No reservations here" description="Guest bookings from your site and stays you enter by hand show up here." action={newButton} />}
        >
          <DataTable rows={t.page.rows} columns={columns} getKey={(r) => r.id} caption="Reservations" stack />
        </ListSection>
      </PageBody>
    </>
  );
}
