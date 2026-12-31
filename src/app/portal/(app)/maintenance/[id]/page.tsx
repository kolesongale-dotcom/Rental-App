import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FileText } from "lucide-react";
import { requireTenant } from "@/lib/auth/tenant-session";
import { NotFoundError } from "@/lib/permissions/context";
import { portalTicket } from "@/server/portal/data";
import { StatusBadge } from "@/components/shared/status-badge";
import { formatDateTime } from "@/components/shared/format";

export const metadata: Metadata = { title: "Repair request" };

// Adapted from OpenKOS (Apache-2.0): tenant portal maintenance ticket page.
export default async function PortalRepairPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await requireTenant();
  const { id } = await params;
  const r = await portalTicket(t, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const steps = [
    { label: "Sent", at: r.createdAt },
    { label: "Work started", at: r.startedAt },
    { label: "Fixed", at: r.resolvedAt },
    { label: "Closed without a fix", at: r.cancelledAt },
  ].filter((s) => s.at);
  return (
    <>
      <Link href="/portal/maintenance" className="inline-flex items-center gap-1 self-start text-xs text-muted-foreground hover:text-foreground max-lg:-my-3 max-lg:min-h-11 max-lg:text-sm">
        <ArrowLeft className="size-3" /> Repairs
      </Link>
      <div>
        <h1 className="flex flex-wrap items-center gap-2 text-2xl font-bold tracking-tight">
          {r.title} <StatusBadge domain="ticket" value={r.status} />
        </h1>
        <p className="text-sm text-muted-foreground">
          {r.reference} · {r.property}
          {r.unit ? ` · ${r.unit}` : ""}
        </p>
      </div>
      <section className="space-y-4 rounded-xl border bg-card p-4 shadow-2xs">
        {r.description && <p className="text-sm whitespace-pre-wrap">{r.description}</p>}
        <ol className="space-y-1 text-sm">
          {steps.map((s) => (
            <li key={s.label}>
              <span className="font-medium">{s.label}</span> <span className="text-muted-foreground">{formatDateTime(s.at!)}</span>
            </li>
          ))}
        </ol>
        {r.status === "resolved" && r.resolutionNotes && (
          <div>
            <h2 className="text-xs font-medium text-muted-foreground">What was done</h2>
            <p className="text-sm whitespace-pre-wrap">{r.resolutionNotes}</p>
          </div>
        )}
        {r.documents.length > 0 && (
          <div>
            <h2 className="mb-1 text-xs font-medium text-muted-foreground">Your photos</h2>
            <ul className="flex flex-wrap gap-2">
              {r.documents.map((d) => (
                <li key={d.id}>
                  <a href={`/portal/files/${d.fileId}`} target="_blank" rel="noopener" className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs hover:bg-accent">
                    <FileText className="size-3.5" /> {d.title}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </>
  );
}
