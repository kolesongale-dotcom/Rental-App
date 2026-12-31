"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRightLeft, EllipsisVertical, Eye, LogOut, Plus, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { DataTable, type TableColumn } from "@/components/data-table";
import { FilterBar, type FilterMeta } from "@/components/data-table/filter-bar";
import type { PageInfo } from "@/components/data-table/pagination";
import { SearchInput } from "@/components/data-table/search-input";
import { useTable } from "@/components/data-table/use-table";
import { StatusBadge } from "@/components/shared/status-badge";
import { dueDayText, LEASE_STATUS_FILTER, PAYMENT_STATUS_FILTER, termText } from "./lease-format";
import { formatCents } from "@/lib/money";
import { billingLabel } from "@/lib/leases/schedule";
import type { LeaseRow } from "@/server/lt/leases";
import type { LeasableUnit } from "@/server/portfolio";
import type { AssignableTenant } from "@/server/lt/tenants";
import { LeaseFormSheet } from "./lease-form-sheet";
import { MoveOutSheet, RenewLeaseSheet } from "./lease-action-sheets";

export type LeaseCan = { create: boolean; renew: boolean; moveOut: boolean };

function LeaseDetailSheet({ lease, onOpenChange, onAction, can }: { lease: LeaseRow | null; onOpenChange: (o: boolean) => void; onAction: (a: "renew" | "move_out") => void; can: LeaseCan }) {
  const router = useRouter();
  const row = (label: string, value: React.ReactNode) => (
    <div className="flex items-start justify-between gap-4">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-right text-sm">{value}</span>
    </div>
  );
  const open = lease !== null;
  const canAct = lease && (lease.status === "active" || lease.status === "expired");
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="font-mono">{lease?.reference}</SheetTitle>
          <SheetDescription>{lease && `${lease.property.name} · ${lease.unit.name}`}</SheetDescription>
        </SheetHeader>
        {lease && (
          <div className="flex flex-1 flex-col justify-between gap-6 overflow-y-auto px-4 pt-2 pb-6">
            <div className="space-y-6">
              <div className="flex flex-wrap gap-2">
                <StatusBadge domain="lease" value={lease.status} />
                {lease.rentStatus && <StatusBadge domain="rent" value={lease.rentStatus} />}
              </div>
              <section className="space-y-3 rounded-lg border bg-muted/30 p-4">
                {row("Tenants", lease.tenants.map((t) => t.name + (t.isPrimary && lease.tenants.length > 1 ? " (primary)" : "")).join(", "))}
                {row("Term", termText(lease))}
                {row("Rent", `${formatCents(lease.rentCents)}${billingLabel(lease.billingInterval, lease.billingCount)}`)}
                {row("Due", dueDayText(lease))}
                {row("Deposit", formatCents(lease.depositCents))}
                {row("Due now", <span className="tabular-nums">{formatCents(lease.dueNowCents)}</span>)}
                {lease.overdueCents > 0 && row("Overdue", <span className="font-medium text-red-600 tabular-nums">{formatCents(lease.overdueCents)}</span>)}
              </section>
            </div>
            <div className="flex flex-wrap justify-end gap-3">
              {canAct && can.renew && lease.endDate && (
                <Button variant="outline" onClick={() => onAction("renew")}>
                  <RefreshCw className="size-4" /> Renew
                </Button>
              )}
              {canAct && can.moveOut && (
                <Button variant="outline" onClick={() => onAction("move_out")}>
                  <LogOut className="size-4" /> Move Out
                </Button>
              )}
              <Button onClick={() => router.push(`/lt/leases/${lease.id}`)}>
                <Eye className="size-4" /> Open Lease
              </Button>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

// Adapted from OpenKOS (Apache-2.0): leases index table, row menu and sheets.
export function LeasesTable({
  rows,
  info,
  params,
  can,
  today,
  units,
  tenants,
  filters = [LEASE_STATUS_FILTER, PAYMENT_STATUS_FILTER],
  hideColumns = [],
  presetUnitId,
  presetTenantId,
  title,
}: {
  rows: LeaseRow[];
  info: PageInfo;
  params: Record<string, string>;
  can: LeaseCan;
  today: string;
  units: LeasableUnit[];
  tenants: AssignableTenant[];
  filters?: FilterMeta[];
  hideColumns?: string[];
  presetUnitId?: string;
  presetTenantId?: string;
  title?: React.ReactNode;
}) {
  const router = useRouter();
  const table = useTable({ params, defaults: { sort: "status", per_page: "15", page: "1" } });
  const [viewing, setViewing] = useState<LeaseRow | null>(null);
  const [action, setAction] = useState<{ lease: LeaseRow; kind: "renew" | "move_out" | "transfer" } | null>(null);
  const [assigning, setAssigning] = useState(false);

  const columns: TableColumn<LeaseRow>[] = (
    [
      { key: "reference", label: "Reference", sortable: true, className: "font-mono text-xs", render: (l) => l.reference },
      {
        key: "_who", main: true,
        label: "Tenant / Unit",
        render: (l) => (
          <div className="min-w-0">
            <p className="truncate font-medium">{l.tenants.map((t) => t.name).join(", ") || "—"}</p>
            <p className="truncate text-xs text-muted-foreground">
              {l.property.name} · {l.unit.name}
            </p>
          </div>
        ),
      },
      { key: "start_date", label: "Term", sortable: true, className: "text-muted-foreground whitespace-nowrap", render: termText },
      {
        key: "rent",
        label: "Rent",
        sortable: true,
        className: "tabular-nums whitespace-nowrap",
        render: (l) => (
          <>
            {formatCents(l.rentCents)}
            <span className="text-muted-foreground">{billingLabel(l.billingInterval, l.billingCount)}</span>
          </>
        ),
      },
      { key: "due_day", label: "Due", sortable: true, className: "text-muted-foreground", render: dueDayText },
      { key: "_payment", label: "Payment", render: (l) => (l.rentStatus ? <StatusBadge domain="rent" value={l.rentStatus} /> : <span className="text-muted-foreground">—</span>) },
      { key: "status", label: "Status", sortable: true, render: (l) => <StatusBadge domain="lease" value={l.status} /> },
      {
        key: "_actions",
        label: "",
        className: "w-12",
        render: (l) => {
          const live = l.status === "active" || l.status === "expired";
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                <Button variant="ghost" size="icon" className="size-8" aria-label={`Actions for ${l.reference}`}>
                  <EllipsisVertical className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                <DropdownMenuItem onSelect={() => router.push(`/lt/leases/${l.id}`)}>
                  <Eye className="size-4" /> View
                </DropdownMenuItem>
                {live && can.renew && l.endDate && (
                  <DropdownMenuItem onSelect={() => setAction({ lease: l, kind: "renew" })}>
                    <RefreshCw className="size-4" /> Renew
                  </DropdownMenuItem>
                )}
                {live && can.moveOut && can.create && (
                  <DropdownMenuItem onSelect={() => setAction({ lease: l, kind: "transfer" })}>
                    <ArrowRightLeft className="size-4" /> Move to Another Unit
                  </DropdownMenuItem>
                )}
                {live && can.moveOut && (
                  <DropdownMenuItem variant="destructive" onSelect={() => setAction({ lease: l, kind: "move_out" })}>
                    <LogOut className="size-4" /> Move Out
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ] satisfies TableColumn<LeaseRow>[]
  ).filter((c) => !hideColumns.includes(c.key));

  return (
    <>
      <div className="flex flex-col gap-4">
        {(title || can.create) && (
          <div className="flex items-center justify-between gap-4">
            <div>{title}</div>
            {can.create && (
              <Button onClick={() => setAssigning(true)}>
                <Plus className="size-4" /> Assign Tenant
              </Button>
            )}
          </div>
        )}
        <FilterBar
          filters={filters}
          activeFilters={table.activeFilters}
          activeFilterCount={table.activeFilterCount}
          onToggleOption={table.toggleFilterOption}
          onClearAll={table.clearAllFilters}
          searchInput={
            <SearchInput value={table.searchValue} onChange={table.onSearchChange} onClear={table.clearSearch} placeholder="Search by reference, tenant or unit..." />
          }
        />
        <DataTable
          columns={columns}
          rows={rows}
          currentSort={params.sort}
          onSort={table.toggleSort}
          onRowClick={setViewing}
          info={info}
          onPageChange={table.goToPage}
          onPerPageChange={table.setPerPage}
          noun="leases"
          pending={table.pending}
          empty={{
            message: table.searchValue || table.activeFilterCount ? "No leases match your search." : "No leases yet.",
            action: can.create ? <Button onClick={() => setAssigning(true)}>Assign a tenant</Button> : undefined,
          }}
        />
      </div>
      <LeaseDetailSheet lease={viewing} can={can} onOpenChange={(o) => !o && setViewing(null)} onAction={(kind) => viewing && (setAction({ lease: viewing, kind }), setViewing(null))} />
      {action?.kind === "renew" && <RenewLeaseSheet lease={action.lease} open onOpenChange={(o) => !o && setAction(null)} />}
      {(action?.kind === "move_out" || action?.kind === "transfer") && (
        <MoveOutSheet lease={action.lease} open mode={action.kind} units={units} today={today} onOpenChange={(o) => !o && setAction(null)} />
      )}
      {assigning && (
        <LeaseFormSheet open={assigning} onOpenChange={setAssigning} units={units} tenants={tenants} today={today} unitId={presetUnitId} tenantId={presetTenantId} />
      )}
    </>
  );
}
