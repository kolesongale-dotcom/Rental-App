import type { Metadata } from "next";
import { Users } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { formatISODate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { guestTable } from "@/server/st/guests";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { DataTable, ListSection, type Column } from "@/components/st/list";
import { EmptyState, Muted, PageBody, PageHeader, RowLink, SubLine } from "@/components/st/ui";

export const metadata: Metadata = { title: "Guests" };
const BASE = "/st/guests";
type Row = Awaited<ReturnType<typeof guestTable>>["page"]["rows"][number];

// Adapted from Openfront Rental (MIT): guests workspace.
export default async function GuestsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "guests.view")) return <NoAccess />;
  const t = await guestTable(ctx, await searchParams);
  const columns: Column<Row>[] = [
    { id: "guest", header: "Guest", cell: (r) => <div className="max-w-xs min-w-0"><RowLink href={`${BASE}/${r.id}`}>{r.name}</RowLink><SubLine className="break-all">{r.email}</SubLine><SubLine mobileOnly="md">{r.phone ?? ""}</SubLine></div> },
    { id: "phone", header: "Phone", hideBelow: "md", cell: (r) => r.phone ?? <Muted>—</Muted> },
    { id: "next", header: "Next stay", hideBelow: "lg", cell: (r) => (r.next ? <div><span>{formatISODate(r.next.checkIn)}</span><SubLine>{r.next.title}</SubLine></div> : <Muted>—</Muted>) },
    { id: "stays", header: "Stays", align: "right", cell: (r) => <div><span className="font-medium">{r.stays}</span><SubLine>{formatCents(r.spentCents)}</SubLine></div> },
  ];
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Guests" }]} />
      <PageHeader title="Guests" description="Everyone who has booked. A guest is matched by email, so returning guests keep one profile." />
      <PageBody>
        <ListSection
          base={BASE}
          view={t.view}
          q={t.q}
          placeholder="Search name, email or phone"
          noun={{ one: "guest", many: "guests" }}
          total={t.total}
          visible={t.matching}
          page={t.page}
          tabs={[
            { id: "all", label: "All", count: t.counts.all },
            { id: "upcoming", label: "Upcoming stay", count: t.counts.upcoming },
            { id: "returning", label: "Returning", count: t.counts.returning },
          ]}
          empty={<EmptyState icon={Users} title="No guests yet" description="Guests appear here after their first booking." />}
        >
          <DataTable rows={t.page.rows} columns={columns} getKey={(r) => r.id} caption="Guests" />
        </ListSection>
      </PageBody>
    </>
  );
}
