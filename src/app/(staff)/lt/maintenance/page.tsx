import type { Metadata } from "next";
import { AlertTriangle, CheckCircle2, Hammer, Wrench } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { flatParams } from "@/server/table";
import { ticketTable } from "@/server/lt/maintenance";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { Heading } from "@/components/shared/heading";
import { StatCards } from "@/components/shared/stat-cards";
import { TicketsTable } from "@/components/lt/tickets-table";
import { TICKET_ASSIGNED_FILTER, TICKET_PRIORITY_FILTER, TICKET_STATUS_FILTER } from "@/components/lt/lease-format";
import { ticketDeps } from "./deps";

export const metadata: Metadata = { title: "Maintenance" };

// Adapted from OpenKOS (Apache-2.0): maintenance-tickets index.
export default async function MaintenancePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "maintenance.view")) return <NoAccess />;
  const raw = flatParams(await searchParams);
  // Default view: what still needs doing.
  const params = raw.status === undefined && !raw.search ? { ...raw, status: "reported,in_progress" } : raw;
  const [{ data, sort, search, stats, ...info }, deps] = await Promise.all([ticketTable(ctx, params), ticketDeps(ctx)]);
  return (
    <>
      <ModuleHeader crumbs={[{ title: "Maintenance", href: "/lt/maintenance" }]} />
      <div className="workspace-enter flex h-full flex-1 flex-col gap-4 overflow-x-auto rounded-xl p-4">
        <Heading title="Maintenance Tickets" description="Track and manage repairs and issues." />
        <StatCards
          stats={[
            { label: "Open", value: stats.open, icon: Wrench, hint: "Reported or in progress" },
            { label: "Urgent or High", value: stats.urgent, icon: AlertTriangle, tone: stats.urgent > 0 ? "danger" : "default", hint: "Open tickets" },
            { label: "In Progress", value: stats.inProgress, icon: Hammer },
            { label: "Resolved This Month", value: stats.resolvedThisMonth, icon: CheckCircle2 },
          ]}
        />
        <TicketsTable
          rows={data}
          info={info}
          params={{ ...params, sort, search, per_page: String(info.perPage), page: String(info.page) }}
          filters={[
            TICKET_STATUS_FILTER,
            TICKET_PRIORITY_FILTER,
            TICKET_ASSIGNED_FILTER,
            ...(deps.formDeps.length > 1 ? [{ key: "properties", label: "Properties", options: deps.formDeps.map((p) => ({ value: p.id, label: p.name })) }] : []),
          ]}
          can={deps.can}
          formDeps={deps.formDeps}
          staff={deps.staff}
          selfId={deps.selfId}
          emptyMessage="Nothing open. Use New Ticket to report an issue."
        />
      </div>
    </>
  );
}
