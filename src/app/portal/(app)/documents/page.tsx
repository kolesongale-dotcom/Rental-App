import type { Metadata } from "next";
import { Download, FileText } from "lucide-react";
import { requireTenant } from "@/lib/auth/tenant-session";
import { portalDocuments } from "@/server/portal/data";
import { DOCUMENT_TYPE_LABELS, fileSize } from "@/components/lt/document-format";
import { formatDate } from "@/components/shared/format";

export const metadata: Metadata = { title: "Documents" };

export default async function PortalDocumentsPage() {
  const t = await requireTenant();
  const docs = await portalDocuments(t);
  return (
    <>
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Documents</h1>
        <p className="text-sm text-muted-foreground">Your lease and other papers your landlord shared, plus files you sent.</p>
      </div>
      <section className="rounded-xl border bg-card shadow-2xs">
        {docs.length ? (
          <ul className="divide-y">
            {docs.map((d) => (
              <li key={d.id} className="flex items-center gap-3 px-4 py-3">
                <FileText className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                <a href={`/portal/files/${d.fileId}`} target="_blank" rel="noopener" className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium hover:underline">{d.title}</span>
                  <span className="block text-xs text-muted-foreground">
                    {DOCUMENT_TYPE_LABELS[d.type] ?? d.type} · {fileSize(d.sizeBytes)} · {d.fromMe ? "sent by you" : "added"} {formatDate(d.createdAt)}
                  </span>
                </a>
                <a href={`/portal/files/${d.fileId}?download=1`} className="inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground" aria-label={`Download ${d.title}`}>
                  <Download className="size-4" />
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-6 text-sm text-muted-foreground">Nothing shared with you yet.</p>
        )}
      </section>
    </>
  );
}
