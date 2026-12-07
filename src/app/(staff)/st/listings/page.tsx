import type { Metadata } from "next";
import Link from "next/link";
import { AlertCircle, BadgeCheck, CircleDollarSign, Home, Plus } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { selectedPropertyId } from "@/lib/property-filter";
import { formatCents } from "@/lib/money";
import { BOOKING_MODE_LABELS, stayLengthText } from "@/lib/stays/listing";
import { listingTable } from "@/server/st/listings";
import { Button } from "@/components/ui/button";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { DataTable, ListSection, listHref, type Column } from "@/components/st/list";
import { EmptyState, Muted, PageBody, PageHeader, plural, ReadinessSegments, RowLink, StatTiles, StatusBadge, SubLine, toneText } from "@/components/st/ui";

export const metadata: Metadata = { title: "Listings" };
const BASE = "/st/listings";

type Row = Awaited<ReturnType<typeof listingTable>>["page"]["rows"][number];

// Adapted from Openfront Rental (MIT): listings workspace.
export default async function ListingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "listings.view")) return <NoAccess />;
  const sp = await searchParams;
  const propertyId = await selectedPropertyId(ctx, typeof sp.property === "string" ? sp.property : null);
  const t = await listingTable(ctx, sp, propertyId);
  const mayCreate = can(ctx, "listings.manage");
  const nightly = (r: Row) => (r.nightlyCents > 0 ? formatCents(r.nightlyCents) : <span className={toneText.warning}>Not priced</span>);
  const columns: Column<Row>[] = [
    {
      id: "listing",
      header: "Listing",
      cell: (r) => (
        <div className="max-w-sm min-w-0">
          <RowLink href={`${BASE}/${r.id}`}>{r.title}</RowLink>
          <SubLine>
            {r.property.name} · {r.unit.name}
          </SubLine>
          <SubLine mobileOnly="md">{r.ready ? "All readiness checks pass" : `${r.readiness.filter((c) => c.ready).length}/${r.readiness.length} readiness checks`}</SubLine>
          <SubLine mobileOnly="sm">
            {nightly(r)} · {plural(r.minStay, "night")} min
          </SubLine>
        </div>
      ),
    },
    { id: "status", header: "Status", cell: (r) => <div><StatusBadge status={r.status} />{r.status === "published" && !r.ready && <SubLine className={toneText.warning}>Needs attention</SubLine>}</div> },
    { id: "readiness", header: "Readiness", hideBelow: "md", cell: (r) => <ReadinessSegments checks={r.readiness} showMissing /> },
    { id: "rate", header: "Nightly", align: "right", hideBelow: "sm", cell: (r) => <div><span className="font-medium">{nightly(r)}</span><SubLine>{r.plan ? `${r.plan.name} · ` : ""}{stayLengthText(r.minStay, r.maxStay)}</SubLine></div> },
    { id: "booking", header: "Booking", hideBelow: "lg", cell: (r) => <Muted>{BOOKING_MODE_LABELS[r.bookingMode]}</Muted> },
    { id: "sleeps", header: "Sleeps", align: "right", hideBelow: "xl", cell: (r) => r.unit.capacity ?? <Muted>—</Muted> },
  ];
  const newButton = mayCreate ? (
    <Button asChild size="sm">
      <Link href={`${BASE}/new`}>
        <Plus aria-hidden /> New listing
      </Link>
    </Button>
  ) : null;
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Listings" }]} />
      <PageHeader title="Listings" description="The guest-facing page for each short-term unit. Fix what's missing before a listing goes live." actions={newButton} />
      <PageBody>
        <StatTiles
          items={[
            { label: "Live listings", value: t.stats.live, hint: `of ${plural(t.total, "listing")}`, icon: Home, href: listHref(BASE, { view: "published" }), active: t.view === "published" },
            { label: "Needs attention", value: t.stats.attention, hint: "missing a readiness check", tone: t.stats.attention ? "warning" : "success", icon: AlertCircle, href: listHref(BASE, { view: "attention" }), active: t.view === "attention" },
            { label: "Average nightly", value: t.stats.averageNightly ? formatCents(t.stats.averageNightly) : "—", hint: "across current listings", icon: CircleDollarSign },
            { label: "Units without a listing", value: t.stats.unitsWithout, hint: "short-term units", tone: t.stats.unitsWithout ? "warning" : undefined, icon: BadgeCheck },
          ]}
        />
        <ListSection
          base={BASE}
          view={t.view}
          q={t.q}
          placeholder="Search title, property or unit"
          noun={{ one: "listing", many: "listings" }}
          total={t.total}
          visible={t.matching}
          page={t.page}
          tabs={[
            { id: "all", label: "All", count: t.counts.all },
            { id: "attention", label: "Needs attention", count: t.counts.attention, tone: "warning" },
            { id: "published", label: "Published", count: t.counts.published },
            { id: "unpublished", label: "Not live", count: t.counts.unpublished },
          ]}
          empty={<EmptyState icon={Home} title="No listings yet" description="Create a listing for each short-term unit: its description, house rules, rates and payment link." action={newButton} />}
        >
          <DataTable rows={t.page.rows} columns={columns} getKey={(r) => r.id} caption="Listings" />
        </ListSection>
      </PageBody>
    </>
  );
}
