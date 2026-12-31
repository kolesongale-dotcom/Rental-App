"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Ban, CheckCircle2, EllipsisVertical, Eye, Pencil, Play, Plus, Trash2, UserCheck, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { DataTable, type TableColumn } from "@/components/data-table";
import { FilterBar, type FilterMeta } from "@/components/data-table/filter-bar";
import type { PageInfo } from "@/components/data-table/pagination";
import { SearchInput } from "@/components/data-table/search-input";
import { useTable } from "@/components/data-table/use-table";
import { StatusBadge } from "@/components/shared/status-badge";
import { formatDateTime } from "@/components/shared/format";
import type { TicketFormDeps, TicketRow } from "@/server/lt/maintenance";
import { TICKET_PRIORITY_FILTER, TICKET_STATUS_FILTER } from "./lease-format";
import { AssignTicketDialog, DeleteTicketDialog, EditTicketSheet, NewTicketSheet, TicketStatusDialog } from "./maintenance-sheets";

export type TicketCan = { create: boolean; update: boolean; assign: boolean; delete: boolean };
export type StaffByProperty = Record<string, { id: string; name: string; role: string }[]>;
type Action = { ticket: TicketRow; kind: "edit" | "in_progress" | "resolved" | "cancelled" | "assign" | "delete" } | null;

// Adapted from OpenKOS (Apache-2.0): maintenance-tickets index (table, row actions, dialogs).
export function TicketsTable({
  rows,
  info,
  params,
  filters = [TICKET_STATUS_FILTER, TICKET_PRIORITY_FILTER],
  can,
  formDeps,
  staff,
  selfId,
  newDefaults,
  emptyMessage = "No maintenance tickets yet.",
}: {
  rows: TicketRow[];
  info: PageInfo;
  params: Record<string, string>;
  filters?: FilterMeta[];
  can: TicketCan;
  formDeps: TicketFormDeps;
  staff: StaffByProperty;
  selfId: string;
  newDefaults?: { propertyId?: string; unitId?: string };
  emptyMessage?: string;
}) {
  const router = useRouter();
  const table = useTable({ params, defaults: { sort: "-created", per_page: "15", page: "1" } });
  const [creating, setCreating] = useState(false);
  const [action, setAction] = useState<Action>(null);
  const close = (o: boolean) => !o && setAction(null);
  const open = (t: TicketRow) => t.status === "reported" || t.status === "in_progress";
  const canSelf = (t: TicketRow) => can.update && (staff[t.property.id] ?? []).some((s) => s.id === selfId);

  const columns: TableColumn<TicketRow>[] = [
    { key: "reference", label: "ID", sortable: true, className: "font-mono text-xs whitespace-nowrap" },
    {
      key: "title",
      main: true,
      label: "Title",
      sortable: true,
      render: (t) => (
        <div className="min-w-0">
          <p className="truncate font-medium">{t.title}</p>
          <p className="truncate text-xs text-muted-foreground">
            {t.property.name} · {t.unit?.name ?? "Common area"}
            {t.blocksUnit && open(t) ? " · unit blocked" : ""}
          </p>
        </div>
      ),
    },
    { key: "priority", label: "Priority", sortable: true, render: (t) => <StatusBadge domain="priority" value={t.priority} /> },
    { key: "status", label: "Status", sortable: true, render: (t) => <StatusBadge domain="ticket" value={t.status} /> },
    { key: "_assignee", label: "Assigned To", className: "text-muted-foreground whitespace-nowrap", render: (t) => t.assignee?.name ?? "—" },
    { key: "created", label: "Created", sortable: true, className: "text-muted-foreground whitespace-nowrap", render: (t) => formatDateTime(t.createdAt) },
    {
      key: "_actions",
      label: "",
      className: "w-12",
      render: (t) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
            <Button variant="ghost" size="icon" className="size-8" aria-label={`Actions for ${t.reference}`}>
              <EllipsisVertical className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
            <DropdownMenuItem onSelect={() => router.push(`/lt/maintenance/${t.id}`)}>
              <Eye className="size-4" /> Open
            </DropdownMenuItem>
            {can.update && t.status === "reported" && (
              <DropdownMenuItem onSelect={() => setAction({ ticket: t, kind: "in_progress" })}>
                <Play className="size-4" /> Start
              </DropdownMenuItem>
            )}
            {can.update && t.status === "in_progress" && (
              <DropdownMenuItem onSelect={() => setAction({ ticket: t, kind: "resolved" })}>
                <CheckCircle2 className="size-4" /> Resolve
              </DropdownMenuItem>
            )}
            {open(t) && canSelf(t) && t.assignee?.id !== selfId && (
              <DropdownMenuItem onSelect={() => setAction({ ticket: t, kind: "assign" })}>
                <UserCheck className="size-4" /> Assign to Me
              </DropdownMenuItem>
            )}
            {open(t) && can.assign && (
              <DropdownMenuItem onSelect={() => setAction({ ticket: t, kind: "assign" })}>
                <UserPlus className="size-4" /> Assign to...
              </DropdownMenuItem>
            )}
            {can.update && (
              <DropdownMenuItem onSelect={() => setAction({ ticket: t, kind: "edit" })}>
                <Pencil className="size-4" /> Edit
              </DropdownMenuItem>
            )}
            {(can.update && open(t)) || can.delete ? <DropdownMenuSeparator /> : null}
            {can.update && open(t) && (
              <DropdownMenuItem onSelect={() => setAction({ ticket: t, kind: "cancelled" })}>
                <Ban className="size-4" /> Cancel
              </DropdownMenuItem>
            )}
            {can.delete && (
              <DropdownMenuItem variant="destructive" onSelect={() => setAction({ ticket: t, kind: "delete" })}>
                <Trash2 className="size-4" /> Delete
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ];

  return (
    <>
      <div className="flex flex-col gap-4">
        {can.create && formDeps.length > 0 && (
          <div className="flex justify-end">
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" /> New Ticket
            </Button>
          </div>
        )}
        <FilterBar
          filters={filters}
          activeFilters={table.activeFilters}
          activeFilterCount={table.activeFilterCount}
          onToggleOption={table.toggleFilterOption}
          onClearAll={table.clearAllFilters}
          searchInput={<SearchInput value={table.searchValue} onChange={table.onSearchChange} onClear={table.clearSearch} placeholder="Search tickets..." />}
        />
        <DataTable
          columns={columns}
          rows={rows}
          currentSort={params.sort}
          onSort={table.toggleSort}
          onRowClick={(t) => router.push(`/lt/maintenance/${t.id}`)}
          info={info}
          onPageChange={table.goToPage}
          onPerPageChange={table.setPerPage}
          noun="tickets"
          pending={table.pending}
          empty={{ message: table.searchValue || table.activeFilterCount ? "No tickets match your search." : emptyMessage }}
        />
      </div>
      {creating && <NewTicketSheet deps={formDeps} defaults={newDefaults} open onOpenChange={setCreating} />}
      {action?.kind === "edit" && <EditTicketSheet ticket={action.ticket} open onOpenChange={close} />}
      {(action?.kind === "in_progress" || action?.kind === "resolved" || action?.kind === "cancelled") && (
        <TicketStatusDialog ticket={action.ticket} status={action.kind} open onOpenChange={close} />
      )}
      {action?.kind === "assign" && (
        <AssignTicketDialog ticket={action.ticket} staff={staff[action.ticket.property.id] ?? []} canAssignOthers={can.assign} selfId={selfId} open onOpenChange={close} />
      )}
      {action?.kind === "delete" && <DeleteTicketDialog ticket={action.ticket} open onOpenChange={close} />}
    </>
  );
}
