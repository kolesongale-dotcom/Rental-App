import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { orNotFound } from "@/lib/page-guard";
import { formatCents } from "@/lib/money";
import { assignableStaff, getTicket, ticketCan } from "@/server/lt/maintenance";
import { documentTable } from "@/server/lt/documents";
import { flatParams } from "@/server/table";
import { DocumentsPanel } from "@/components/lt/documents-panel";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { EntityWorkspaceLayout } from "@/components/shared/entity-workspace-layout";
import { StatusBadge } from "@/components/shared/status-badge";
import { formatDateTime } from "@/components/shared/format";
import { TicketActions } from "./ticket-actions";

export const metadata: Metadata = { title: "Maintenance ticket" };

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-4 py-2.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium">{children || <span className="font-normal text-muted-foreground">—</span>}</dd>
    </div>
  );
}

// Adapted from OpenKOS (Apache-2.0): maintenance-tickets show.
export default async function TicketPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireStaff();
  if (!can(ctx, "maintenance.view")) return <NoAccess />;
  const { id } = await params;
  const t = await orNotFound(getTicket(ctx, id));
  const tc = ticketCan(ctx);
  const raw = flatParams(await searchParams);
  const [staff, docs] = await Promise.all([tc.update || tc.assign ? assignableStaff(ctx, t.property.id) : Promise.resolve([]), documentTable(ctx, "ticket", t.id, raw)]);
  const { data: docRows, sort, search, canEdit, shareable, ...docInfo } = docs;
  const open = t.status === "reported" || t.status === "in_progress";
  return (
    <>
      <ModuleHeader crumbs={[{ title: "Maintenance", href: "/lt/maintenance" }, { title: t.reference }]} />
      <EntityWorkspaceLayout
        title={t.title}
        subtitle={`${t.reference} · ${t.property.name}, ${t.unit?.name ?? "Common area"}`}
        backHref="/lt/maintenance"
        backLabel="All tickets"
        badges={
          <>
            <StatusBadge domain="ticket" value={t.status} />
            <StatusBadge domain="priority" value={t.priority} />
          </>
        }
        actions={<TicketActions ticket={t} can={tc} staff={staff} selfId={ctx.userId} />}
      >
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="space-y-6">
            <section className="rounded-xl border bg-card p-4 shadow-xs">
              <h2 className="mb-2 text-sm font-semibold">Description</h2>
              <p className="text-sm whitespace-pre-wrap text-muted-foreground">{t.description || "No description."}</p>
            </section>
            {(t.resolutionNotes || t.status === "resolved") && (
              <section className="rounded-xl border bg-card p-4 shadow-xs">
                <h2 className="mb-2 text-sm font-semibold">{t.status === "cancelled" ? "Cancellation note" : "Resolution notes"}</h2>
                <p className="text-sm whitespace-pre-wrap text-muted-foreground">{t.resolutionNotes || "None."}</p>
              </section>
            )}
            <section className="space-y-3">
              <h2 className="text-sm font-semibold">Photos and files</h2>
              <DocumentsPanel
                owner={{ kind: "ticket", id: t.id }}
                rows={docRows}
                info={docInfo}
                params={{ ...raw, sort, search, per_page: String(docInfo.perPage), page: String(docInfo.page) }}
                canEdit={canEdit}
                shareable={shareable}
                defaultType="photo"
                emptyMessage="No photos or files yet."
              />
            </section>
          </div>
          <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
            <h2 className="border-b px-4 py-3 text-sm font-semibold">Details</h2>
            <dl className="divide-y">
              <Row label="Property">
                <Link href={`/lt/properties/${t.property.id}`} className="hover:underline">
                  {t.property.name}
                </Link>
              </Row>
              <Row label="Unit">
                {t.unit ? (
                  <Link href={`/lt/properties/${t.property.id}/units/${t.unit.id}`} className="hover:underline">
                    {t.unit.name}
                  </Link>
                ) : (
                  "Common area"
                )}
              </Row>
              {t.unit && <Row label="Unit blocked">{t.blocksUnit ? (open ? "Yes, until closed" : "Was blocked") : "No"}</Row>}
              {t.lease && (
                <Row label="Lease">
                  <Link href={`/lt/leases/${t.lease.id}`} className="font-mono text-xs hover:underline">
                    {t.lease.reference}
                  </Link>
                </Row>
              )}
              <Row label="Assigned to">{t.assignee?.name}</Row>
              <Row label="Reported by">{t.reportedBy}</Row>
              <Row label="Cost">{t.costCents !== null ? formatCents(t.costCents) : null}</Row>
              <Row label="Created">{formatDateTime(t.createdAt)}</Row>
              {t.startedAt && <Row label="Started">{formatDateTime(t.startedAt)}</Row>}
              {t.resolvedAt && <Row label="Resolved">{formatDateTime(t.resolvedAt)}</Row>}
              {t.cancelledAt && <Row label="Cancelled">{formatDateTime(t.cancelledAt)}</Row>}
            </dl>
          </section>
        </div>
      </EntityWorkspaceLayout>
    </>
  );
}
