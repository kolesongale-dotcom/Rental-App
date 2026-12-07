import type { Metadata } from "next";
import Link from "next/link";
import { AlertCircle, CalendarClock, CircleDollarSign, Gauge, Plus } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { selectedPropertyId } from "@/lib/property-filter";
import { formatRange, addDays } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { bpsText, stayLengthText } from "@/lib/stays/listing";
import { listPolicies, ratePlanTable } from "@/server/st/rates";
import { Button } from "@/components/ui/button";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { DataTable, ListSection, listHref, type Column } from "@/components/st/list";
import { Callout, EmptyState, Muted, PageBody, PageHeader, Pill, plural, RowLink, StatTiles, StatusBadge, SubLine, toneText } from "@/components/st/ui";
import { PoliciesPanel } from "@/components/st/rate-widgets";

export const metadata: Metadata = { title: "Rates" };
const BASE = "/st/rates";
type Row = Awaited<ReturnType<typeof ratePlanTable>>["page"]["rows"][number];

// Adapted from Openfront Rental (MIT): pricing workspace.
export default async function RatesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "rates.view")) return <NoAccess />;
  const sp = await searchParams;
  const propertyId = await selectedPropertyId(ctx, typeof sp.property === "string" ? sp.property : null);
  const [t, policies] = await Promise.all([ratePlanTable(ctx, sp, propertyId), listPolicies(ctx)]);
  const manage = can(ctx, "rates.manage");
  const columns: Column<Row>[] = [
    {
      id: "plan",
      header: "Rate plan",
      cell: (r) => (
        <div className="max-w-xs min-w-0">
          <div className="flex min-w-0 items-center gap-2">
            <RowLink href={`${BASE}/${r.id}`} className="truncate">{r.name}</RowLink>
            {r.isDefault && <Pill tone="info">Default</Pill>}
          </div>
          <SubLine>{r.listing.title} · {r.listing.property.name}</SubLine>
          <SubLine mobileOnly="md">{r.policyName ?? (r.policyFromListing ? "Listing's policy" : "No cancellation policy")}</SubLine>
          <SubLine mobileOnly="lg">{stayLengthText(r.minStay, r.maxStay)}</SubLine>
        </div>
      ),
    },
    { id: "status", header: "Status", cell: (r) => <div><StatusBadge status={r.status} />{r.gaps.length > 0 && r.status === "active" && <SubLine className={toneText.warning}>{r.gaps.join(", ")}</SubLine>}</div> },
    { id: "base", header: "Nightly", align: "right", cell: (r) => (r.baseNightlyCents > 0 ? <span className="font-medium">{formatCents(r.baseNightlyCents)}</span> : <span className={toneText.danger}>Not set</span>) },
    { id: "stay", header: "Stay length", hideBelow: "lg", cell: (r) => <Muted className="whitespace-nowrap">{stayLengthText(r.minStay, r.maxStay)}</Muted> },
    { id: "policy", header: "Cancellation", hideBelow: "md", cell: (r) => (r.policyName ? <span className="block max-w-[12rem] truncate">{r.policyName}</span> : r.policyFromListing ? <Muted>From listing</Muted> : <span className={toneText.warning}>Missing</span>) },
    { id: "discounts", header: "Discounts", hideBelow: "xl", cell: (r) => <Muted>{[r.weeklyDiscountBps && `${bpsText(r.weeklyDiscountBps)} weekly`, r.monthlyDiscountBps && `${bpsText(r.monthlyDiscountBps)} monthly`].filter(Boolean).join(" · ") || "None"}</Muted> },
    { id: "seasons", header: "Seasons", hideBelow: "xl", cell: (r) => (r.nextSeason ? <div><span>{plural(r.seasons, "season")}</span><SubLine>{r.nextSeason.name} · {formatRange(r.nextSeason.startDate, addDays(r.nextSeason.endDate, -1))}</SubLine></div> : <Muted>None</Muted>) },
  ];
  const newButton = manage ? (
    <Button asChild size="sm">
      <Link href={`${BASE}/new`}><Plus aria-hidden /> New rate plan</Link>
    </Button>
  ) : null;
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Rates" }]} />
      <PageHeader title="Rates" description="Rate plans, seasons and cancellation policies, and any live listing that can't be priced." actions={newButton} />
      <PageBody>
        {t.stats.unpriced.length > 0 && (
          <Callout tone="danger" title={`${plural(t.stats.unpriced.length, "live listing")} can't be priced`}>
            Published without a nightly rate:{" "}
            {t.stats.unpriced.map((l, i) => (
              <span key={l.id}>{i ? ", " : ""}<Link href={`/st/listings/${l.id}`} className="font-medium underline underline-offset-2">{l.title}</Link></span>
            ))}
            .
          </Callout>
        )}
        <StatTiles
          items={[
            { label: "Active plans", value: t.stats.active, hint: `${t.total} total`, icon: Gauge, href: listHref(BASE, { view: "active" }), active: t.view === "active" },
            { label: "Priced live listings", value: `${t.stats.liveListings - t.stats.unpriced.length}/${t.stats.liveListings}`, hint: "have a nightly rate", tone: t.stats.unpriced.length ? "danger" : "success", icon: CircleDollarSign },
            { label: "Upcoming seasons", value: t.stats.seasons, hint: "date windows with their own price", icon: CalendarClock },
            { label: "Needs attention", value: t.counts.attention, hint: "off, unpriced or no policy", tone: t.counts.attention ? "warning" : "success", icon: AlertCircle, href: listHref(BASE, { view: "attention" }), active: t.view === "attention" },
          ]}
        />
        <ListSection
          base={BASE}
          view={t.view}
          q={t.q}
          placeholder="Search plan, listing or policy"
          noun={{ one: "rate plan", many: "rate plans" }}
          total={t.total}
          visible={t.matching}
          page={t.page}
          tabs={[
            { id: "all", label: "All", count: t.counts.all },
            { id: "attention", label: "Needs attention", count: t.counts.attention, tone: "warning" },
            { id: "active", label: "Active", count: t.counts.active },
            { id: "inactive", label: "Off", count: t.counts.inactive },
          ]}
          empty={<EmptyState icon={CircleDollarSign} title="No rate plans yet" description="Listings sell on their own nightly rate. Add a rate plan for seasons, stay discounts and different cancellation terms." action={newButton} />}
        >
          <DataTable rows={t.page.rows} columns={columns} getKey={(r) => r.id} caption="Rate plans" />
        </ListSection>
        <PoliciesPanel policies={policies} canManage={manage} />
      </PageBody>
    </>
  );
}
