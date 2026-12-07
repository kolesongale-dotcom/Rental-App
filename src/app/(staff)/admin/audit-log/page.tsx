import type { Metadata } from "next";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { flatParams } from "@/server/table";
import { listAuditLog } from "@/server/admin/audit";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { AuditTable } from "./audit-table";

export const metadata: Metadata = { title: "Audit log" };

export default async function AuditLogPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "audit.view")) return <NoAccess />;
  const { data, params, ...info } = await listAuditLog(ctx, flatParams(await searchParams));
  return (
    <>
      <ModuleHeader crumbs={[{ title: "Audit log", href: "/admin/audit-log" }]} />
      <AuditTable rows={data} info={info} params={{ search: params.search, sort: params.sort.raw, per_page: String(params.per_page), page: String(params.page) }} />
    </>
  );
}
