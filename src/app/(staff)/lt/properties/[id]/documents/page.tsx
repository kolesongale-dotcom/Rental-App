import type { Metadata } from "next";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { flatParams } from "@/server/table";
import { documentTable } from "@/server/lt/documents";
import { NoAccess } from "@/components/shell/no-access";
import { DocumentsPanel } from "@/components/lt/documents-panel";
import { PropertyFrame, loadPropertyFrame } from "../frame";

export const metadata: Metadata = { title: "Documents" };

// Adapted from OpenKOS (Apache-2.0): workspace Documents tab.
export default async function DocumentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireStaff();
  if (!can(ctx, "properties.view")) return <NoAccess />;
  const { id } = await params;
  const raw = flatParams(await searchParams);
  const data = await loadPropertyFrame(ctx, id);
  const { data: rows, sort, search, canEdit, shareable, ...info } = await documentTable(ctx, "property", id, raw);
  return (
    <PropertyFrame ctx={ctx} data={data} active="documents">
      <DocumentsPanel
        owner={{ kind: "property", id }}
        rows={rows}
        info={info}
        params={{ ...raw, sort, search, per_page: String(info.perPage), page: String(info.page) }}
        canEdit={canEdit}
        shareable={shareable}
        showAttachedTo
        emptyMessage="No documents yet. This lists property files plus documents on its leases and tickets."
      />
    </PropertyFrame>
  );
}
