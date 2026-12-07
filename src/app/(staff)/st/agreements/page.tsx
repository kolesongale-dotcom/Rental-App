import type { Metadata } from "next";
import Link from "next/link";
import { FileSignature, Pencil } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { selectedPropertyId } from "@/lib/property-filter";
import { formatRange } from "@/lib/dates";
import { AGREEMENT_STATUS_LABELS } from "@/lib/stays/ops";
import { RESERVATION_STATUS_LABELS } from "@/lib/stays/reservation";
import { agreementTable } from "@/server/st/stay-ops";
import { Button } from "@/components/ui/button";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { DataTable, ListSection, type Column } from "@/components/st/list";
import { AGREEMENT_TONE } from "@/components/st/ops-tones";
import { EmptyState, Muted, PageBody, PageHeader, RowLink, StatusBadge, SubLine } from "@/components/st/ui";

export const metadata: Metadata = { title: "Agreements" };
const BASE = "/st/agreements";
type Row = Awaited<ReturnType<typeof agreementTable>>["rows"][number];
const when = (d: Date | null) => (d ? new Date(d).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "");

// Adapted from Openfront Rental (MIT): stay agreements.
export default async function AgreementsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "reservations.view")) return <NoAccess />;
  const sp = await searchParams;
  const propertyId = await selectedPropertyId(ctx, typeof sp.property === "string" ? sp.property : null);
  const t = await agreementTable(ctx, sp, propertyId);
  const columns: Column<Row>[] = [
    { id: "guest", header: "Guest", cell: (a) => <div className="min-w-0"><RowLink href={`${BASE}/${a.id}`}>{a.guest}</RowLink><SubLine><span className="font-mono">{a.reservation.confirmationCode}</span> · version {a.version}</SubLine></div> },
    { id: "status", header: "Status", cell: (a) => <div><StatusBadge tone={AGREEMENT_TONE[a.status]} label={AGREEMENT_STATUS_LABELS[a.status]} />{a.signedAt && <SubLine>{when(a.signedAt)}</SubLine>}</div> },
    { id: "stay", header: "Stay", hideBelow: "md", cell: (a) => <div><span className="whitespace-nowrap">{formatRange(a.checkIn, a.checkOut)}</span><SubLine>{a.reservation.listing.title}</SubLine></div> },
    { id: "res", header: "Reservation", hideBelow: "lg", cell: (a) => <Muted>{RESERVATION_STATUS_LABELS[a.reservation.status]}</Muted> },
  ];
  // One agreement per stay, so the list is shown whole (no paging).
  const page = { rows: t.rows, page: 1, pageCount: 1, start: t.rows.length ? 1 : 0, end: t.rows.length };
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Agreements" }]} />
      <PageHeader
        title="Agreements"
        description="Each confirmed stay gets a rental agreement. Guests sign it on their trip page by typing their name."
        actions={can(ctx, "listings.manage") && ctx.propertyScope.all && <Button asChild size="sm" variant="outline"><Link href={`${BASE}/terms`}><Pencil aria-hidden /> Edit wording</Link></Button>}
      />
      <PageBody>
        <ListSection
          base={BASE}
          view={t.view}
          q={t.q}
          placeholder="Search guest, code or listing"
          noun={{ one: "agreement", many: "agreements" }}
          total={t.total}
          visible={t.rows.length}
          page={page}
          tabs={[
            { id: "unsigned", label: "Not signed", count: t.counts.unsigned, tone: "warning" },
            { id: "signed", label: "Signed", count: t.counts.signed },
            { id: "void", label: "Void", count: t.counts.void },
            { id: "all", label: "All", count: t.counts.all },
          ]}
          empty={<EmptyState icon={FileSignature} title="No agreements here" description="Agreements are made when stays are confirmed." />}
        >
          <DataTable rows={t.rows} columns={columns} getKey={(a) => a.id} caption="Agreements" />
        </ListSection>
      </PageBody>
    </>
  );
}
