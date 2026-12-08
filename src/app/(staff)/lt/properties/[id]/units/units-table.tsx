"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, EllipsisVertical, Eye, Pencil, Plus, RotateCcw, UserPlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { DataTable, type TableColumn } from "@/components/data-table";
import { FilterBar } from "@/components/data-table/filter-bar";
import type { PageInfo } from "@/components/data-table/pagination";
import { SearchInput } from "@/components/data-table/search-input";
import { useTable } from "@/components/data-table/use-table";
import { StatusBadge } from "@/components/shared/status-badge";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useSubmit } from "@/components/lt/form";
import { UnitFormSheet } from "@/components/lt/unit-form-sheet";
import { LeaseFormSheet } from "@/components/lt/lease-form-sheet";
import { UNIT_STATUS_FILTER, unitSize } from "@/components/lt/lease-format";
import { formatCents } from "@/lib/money";
import { billingLabel } from "@/lib/leases/schedule";
import type { LeasableUnit, UnitView } from "@/server/portfolio";
import type { AssignableTenant } from "@/server/lt/tenants";
import { unitStatusAction } from "../../../actions";

type Can = { create: boolean; update: boolean; delete: boolean; assign: boolean };

// Adapted from OpenKOS (Apache-2.0): property → Units tab with UnitFormSheet and AssignTenantSheet.
export function UnitsTable({
  propertyId,
  rows,
  info,
  params,
  can,
  units,
  tenants,
  today,
}: {
  propertyId: string;
  rows: UnitView[];
  info: PageInfo;
  params: Record<string, string>;
  can: Can;
  units: LeasableUnit[];
  tenants: AssignableTenant[];
  today: string;
}) {
  const router = useRouter();
  const table = useTable({ params, defaults: { sort: "name", per_page: "15", page: "1" } });
  const [form, setForm] = useState<{ open: boolean; unit: UnitView | null }>({ open: false, unit: null });
  const [assigning, setAssigning] = useState<UnitView | null>(null);
  const [confirm, setConfirm] = useState<{ u: UnitView; op: "delete" | "restore" } | null>(null);
  const { submit, pending } = useSubmit(() => setConfirm(null));
  const href = (u: UnitView) => `/lt/properties/${propertyId}/units/${u.id}`;
  const canAssign = (u: UnitView) =>
    can.assign && u.kind === "long_term" && !u.archived && (u.status === "available" || u.status === "occupied") && (u.capacity === null || (u.activeLease?.tenants.length ?? 0) < u.capacity);

  const columns: TableColumn<UnitView>[] = [
    { key: "name", label: "Unit", sortable: true, className: "font-medium", render: (u) => <>{u.name}{u.isWholeProperty && <span className="ml-2 text-xs font-normal text-muted-foreground">Whole property</span>}</> },
    {
      key: "_kind",
      label: "Type",
      render: (u) => <Badge variant={u.kind === "short_term" ? "secondary" : "outline"}>{u.kind === "short_term" ? "Short-term" : "Long-term"}</Badge>,
    },
    { key: "floor", label: "Floor", sortable: true, className: "text-muted-foreground", render: (u) => u.floorLabel ?? "—" },
    { key: "size", label: "Size", sortable: true, className: "text-muted-foreground whitespace-nowrap", render: unitSize },
    {
      key: "_rate",
      label: "Asking Rent",
      className: "tabular-nums whitespace-nowrap",
      render: (u) => (u.rate ? `${formatCents(u.rate.amountCents)}${billingLabel(u.rate.interval, u.rate.intervalCount)}` : <span className="text-muted-foreground">—</span>),
    },
    {
      key: "_tenants",
      label: "Tenants",
      render: (u) =>
        u.kind === "short_term" ? (
          <span className="text-muted-foreground">—</span>
        ) : u.activeLease ? (
          <span className="text-sm">
            {u.activeLease.tenants.map((t) => t.name).join(", ")}
            {u.capacity !== null && <span className="ml-1 text-xs text-muted-foreground">({u.activeLease.tenants.length}/{u.capacity})</span>}
          </span>
        ) : (
          <span className="text-muted-foreground">Vacant</span>
        ),
    },
    {
      key: "status",
      label: "Status",
      sortable: true,
      render: (u) => (u.archived ? <StatusBadge domain="property" value="archived" /> : <StatusBadge domain="unit" value={u.status} />),
    },
    {
      key: "_actions",
      label: "",
      className: "w-12",
      render: (u) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
            <Button variant="ghost" size="icon" className="size-8" aria-label={`Actions for ${u.name}`}>
              <EllipsisVertical className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
            {!u.archived && (
              <DropdownMenuItem onSelect={() => router.push(href(u))}>
                <Eye className="size-4" /> View
              </DropdownMenuItem>
            )}
            {can.update && !u.archived && (
              <DropdownMenuItem onSelect={() => setForm({ open: true, unit: u })}>
                <Pencil className="size-4" /> Edit
              </DropdownMenuItem>
            )}
            {canAssign(u) && (
              <DropdownMenuItem onSelect={() => setAssigning(u)}>
                <UserPlus className="size-4" /> {u.activeLease ? "Add Co-tenant" : "Assign Tenant"}
              </DropdownMenuItem>
            )}
            {can.delete && !u.archived && !u.activeLease && (
              <DropdownMenuItem variant="destructive" onSelect={() => setConfirm({ u, op: "delete" })}>
                <Archive className="size-4" /> Archive
              </DropdownMenuItem>
            )}
            {can.update && u.archived && (
              <DropdownMenuItem onSelect={() => setConfirm({ u, op: "restore" })}>
                <RotateCcw className="size-4" /> Restore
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
        <FilterBar
          filters={[UNIT_STATUS_FILTER]}
          activeFilters={table.activeFilters}
          activeFilterCount={table.activeFilterCount}
          onToggleOption={table.toggleFilterOption}
          onClearAll={table.clearAllFilters}
          searchInput={
            <div className="flex w-full gap-2">
              <SearchInput value={table.searchValue} onChange={table.onSearchChange} onClear={table.clearSearch} placeholder="Search units..." />
              {can.create && (
                <Button onClick={() => setForm({ open: true, unit: null })} className="shrink-0">
                  <Plus className="size-4" /> Add Unit
                </Button>
              )}
            </div>
          }
        />
        <DataTable
          columns={columns}
          rows={rows}
          currentSort={params.sort}
          onSort={table.toggleSort}
          onRowClick={(u) => !u.archived && router.push(href(u))}
          info={info}
          onPageChange={table.goToPage}
          onPerPageChange={table.setPerPage}
          noun="units"
          pending={table.pending}
          empty={{
            message: table.searchValue || table.activeFilterCount ? "No units match your search." : "No units yet.",
            action: can.create ? <Button onClick={() => setForm({ open: true, unit: null })}>Add a unit</Button> : undefined,
          }}
        />
      </div>
      {form.open && <UnitFormSheet key={form.unit?.id ?? "new"} propertyId={propertyId} unit={form.unit} open={form.open} onOpenChange={(open) => setForm((f) => ({ ...f, open }))} />}
      {assigning && (
        <LeaseFormSheet open onOpenChange={(o) => !o && setAssigning(null)} units={units} tenants={tenants} unitId={assigning.id} today={today} />
      )}
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm?.op === "delete" ? "Archive unit" : "Restore unit"}
        description={
          <>
            {confirm?.op === "delete" ? "Archive" : "Restore"} <span className="font-medium">{confirm?.u.name}</span>?
            {confirm?.op === "delete" && " Its lease and invoice history is kept."}
          </>
        }
        confirmLabel={confirm?.op === "delete" ? "Archive" : "Restore"}
        destructive={confirm?.op === "delete"}
        pending={pending}
        onConfirm={() => confirm && submit(() => unitStatusAction(propertyId, confirm.u.id, confirm.op))}
      />
    </>
  );
}
