import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink, Globe } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { selectedPropertyId } from "@/lib/property-filter";
import { bookingSiteUnits } from "@/server/st/listings";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { DataTable, type Column } from "@/components/st/list";
import { EmptyState, Muted, PageBody, PageHeader, plural, RowLink, Section, StatusBadge, SubLine } from "@/components/st/ui";

export const metadata: Metadata = { title: "Booking site" };

type Row = Awaited<ReturnType<typeof bookingSiteUnits>>[number];

/** Every short-term unit and whether guests can see it (D-085). Each unit's page is edited on the unit. */
export default async function BookingSitePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "listings.view")) return <NoAccess />;
  const sp = await searchParams;
  const propertyId = await selectedPropertyId(ctx, typeof sp.property === "string" ? sp.property : null);
  const rows = await bookingSiteUnits(ctx, propertyId);
  const tab = (r: Row) => `/lt/properties/${r.property.id}/units/${r.id}/booking`;
  const columns: Column<Row>[] = [
    {
      id: "unit",
      header: "Unit",
      cell: (r) => (
        <div className="min-w-0">
          <RowLink href={tab(r)}>{r.name}</RowLink>
          <SubLine>{r.property.name}</SubLine>
        </div>
      ),
    },
    {
      id: "status",
      header: "Booking site",
      cell: (r) => (r.page ? <StatusBadge tone={r.page.live ? "success" : "neutral"} label={r.page.live ? "Showing" : "Hidden"} /> : <StatusBadge tone="warning" label="Not set up" />),
    },
    { id: "photos", header: "Photos", align: "right", hideBelow: "sm", cell: (r) => (r.page ? r.page.photos : <Muted>—</Muted>) },
    { id: "sleeps", header: "Sleeps", align: "right", hideBelow: "md", cell: (r) => r.capacity ?? <Muted>—</Muted> },
    {
      id: "view",
      header: <span className="sr-only">Guest page</span>,
      align: "right",
      cell: (r) =>
        r.page?.live ? (
          <Link href={`/stay/${r.page.slug}`} target="_blank" className="tap inline-flex items-center gap-1 text-xs font-medium underline underline-offset-4">
            View <ExternalLink className="size-3" aria-hidden />
          </Link>
        ) : null,
    },
  ];
  const live = rows.filter((r) => r.page?.live).length;
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Booking Site" }]} />
      <PageHeader
        title="Booking Site"
        description={`${plural(live, "unit")} showing to guests. Open a unit to edit its photos, description and details.`}
        actions={
          <Link href="/stay" target="_blank" className="tap inline-flex items-center gap-1.5 text-sm font-medium underline underline-offset-4">
            Open the booking site <ExternalLink className="size-3.5" aria-hidden />
          </Link>
        }
      />
      <PageBody>
        {rows.length === 0 ? (
          <EmptyState icon={Globe} title="No short-term units yet" description="Set a unit's type to Short-term or Both on its property's Units page, and it shows up here." />
        ) : (
          <Section flush>
            <DataTable rows={rows} columns={columns} getKey={(r) => r.id} caption="Short-term units on the booking site" />
          </Section>
        )}
      </PageBody>
    </>
  );
}
