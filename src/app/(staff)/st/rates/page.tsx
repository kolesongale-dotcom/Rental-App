import type { Metadata } from "next";
import { CircleDollarSign } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { selectedPropertyId } from "@/lib/property-filter";
import { formatISODate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { listPolicies } from "@/server/st/rates";
import { pricesOverview } from "@/server/st/prices";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { DataTable, type Column } from "@/components/st/list";
import { EmptyState, Muted, PageBody, PageHeader, RowLink, Section, SubLine, toneText } from "@/components/st/ui";
import { PoliciesPanel } from "@/components/st/rate-widgets";

export const metadata: Metadata = { title: "Prices" };

type Row = Awaited<ReturnType<typeof pricesOverview>>[number];

/** Prices at a glance for every short-term unit (D-085). Each unit's prices are set on its Prices tab. */
export default async function PricesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "rates.view")) return <NoAccess />;
  const sp = await searchParams;
  const propertyId = await selectedPropertyId(ctx, typeof sp.property === "string" ? sp.property : null);
  const [rows, policies] = await Promise.all([pricesOverview(ctx, propertyId), listPolicies(ctx)]);
  const columns: Column<Row>[] = [
    {
      id: "unit",
      header: "Unit",
      cell: (r) => (
        <div className="min-w-0">
          <RowLink href={`/lt/properties/${r.property.id}/units/${r.id}/prices`}>{r.name}</RowLink>
          <SubLine>{r.property.name}</SubLine>
        </div>
      ),
    },
    {
      id: "ranges",
      header: "Set prices",
      cell: (r) =>
        !r.setUp ? <span className={toneText.warning}>Booking page not set up</span>
        : r.upcoming ? <div>{r.upcoming} upcoming<SubLine>through {formatISODate(r.pricedUntil!)}</SubLine></div>
        : <Muted>None upcoming</Muted>,
    },
    { id: "nightly", header: "Nightly", align: "right", hideBelow: "sm", cell: (r) => (r.nightlyCents ? formatCents(r.nightlyCents) : <Muted>—</Muted>) },
    { id: "monthly", header: "Monthly", align: "right", hideBelow: "md", cell: (r) => (r.monthlyCents ? formatCents(r.monthlyCents) : <Muted>—</Muted>) },
    { id: "changeover", header: "Stays run", hideBelow: "lg", cell: (r) => r.changeover ?? <Muted>Any day</Muted> },
  ];
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Prices" }]} />
      <PageHeader title="Prices" description="Open a unit to set its prices for date ranges, fill a season of weeks at once, or set which days stays run." />
      <PageBody>
        {rows.length === 0 ? (
          <EmptyState icon={CircleDollarSign} title="No short-term units yet" description="Set a unit's type to Short-term or Both, and it shows up here." />
        ) : (
          <Section flush>
            <DataTable rows={rows} columns={columns} getKey={(r) => r.id} caption="Prices by unit" />
          </Section>
        )}
        <PoliciesPanel policies={policies} canManage={can(ctx, "rates.manage")} />
      </PageBody>
    </>
  );
}
