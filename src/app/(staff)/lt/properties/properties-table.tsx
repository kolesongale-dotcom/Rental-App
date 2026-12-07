"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, EllipsisVertical, Eye, Pencil, Plus, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { DataTable, type TableColumn } from "@/components/data-table";
import { FilterBar } from "@/components/data-table/filter-bar";
import type { PageInfo } from "@/components/data-table/pagination";
import { SearchInput } from "@/components/data-table/search-input";
import { useTable } from "@/components/data-table/use-table";
import { Heading } from "@/components/shared/heading";
import { StatusBadge } from "@/components/shared/status-badge";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { PROPERTY_TYPE_OPTIONS, PropertyFormSheet } from "@/components/lt/property-form-sheet";
import { useSubmit } from "@/components/lt/form";
import type { PropertyRow } from "@/server/portfolio";
import { propertyStatusAction } from "../actions";

type Can = { create: boolean; update: boolean; archive: boolean };
const typeLabel = (t: string) => PROPERTY_TYPE_OPTIONS.find((o) => o.value === t)?.label ?? t;

// Adapted from OpenKOS (Apache-2.0): Properties index.
export function PropertiesTable({ rows, info, params, can }: { rows: PropertyRow[]; info: PageInfo; params: Record<string, string>; can: Can }) {
  const router = useRouter();
  const table = useTable({ params, defaults: { sort: "name", per_page: "15", page: "1" } });
  const [form, setForm] = useState<{ open: boolean; property: PropertyRow | null }>({ open: false, property: null });
  const [confirm, setConfirm] = useState<{ row: PropertyRow; op: "archive" | "restore" } | null>(null);
  const { submit, pending } = useSubmit(() => setConfirm(null));

  const columns: TableColumn<PropertyRow>[] = [
    { key: "name", label: "Name", sortable: true, className: "font-medium" },
    {
      key: "city",
      label: "Address",
      sortable: true,
      className: "text-muted-foreground",
      render: (p) => `${p.address1}, ${p.city}, ${p.state} ${p.zip}`,
    },
    { key: "type", label: "Type", sortable: true, className: "text-muted-foreground", render: (p) => typeLabel(p.type) },
    { key: "units", label: "Units", sortable: true, className: "tabular-nums" },
    {
      key: "occupied",
      label: "Occupancy",
      sortable: true,
      className: "tabular-nums",
      render: (p) => (p.units ? `${p.occupied} / ${p.units} (${Math.round((p.occupied / p.units) * 100)}%)` : "—"),
    },
    { key: "_status", label: "Status", render: (p) => <StatusBadge domain="property" value={p.status} /> },
    {
      key: "_actions",
      label: "",
      className: "w-12",
      render: (p) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
            <Button variant="ghost" size="icon" className="size-8" aria-label={`Actions for ${p.name}`}>
              <EllipsisVertical className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
            <DropdownMenuItem onSelect={() => router.push(`/lt/properties/${p.id}`)}>
              <Eye className="size-4" /> View
            </DropdownMenuItem>
            {can.update && (
              <DropdownMenuItem onSelect={() => setForm({ open: true, property: p })}>
                <Pencil className="size-4" /> Edit
              </DropdownMenuItem>
            )}
            {can.archive && p.status === "active" && (
              <DropdownMenuItem variant="destructive" onSelect={() => setConfirm({ row: p, op: "archive" })}>
                <Archive className="size-4" /> Archive
              </DropdownMenuItem>
            )}
            {can.update && p.status === "archived" && (
              <DropdownMenuItem onSelect={() => setConfirm({ row: p, op: "restore" })}>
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
      <div className="workspace-enter flex h-full flex-1 flex-col gap-4 overflow-x-auto rounded-xl p-4">
        <div className="flex items-center justify-between gap-4">
          <Heading title="Properties" description="Buildings and homes you rent out long-term" />
          {can.create && (
            <Button onClick={() => setForm({ open: true, property: null })}>
              <Plus className="size-4" /> Add Property
            </Button>
          )}
        </div>
        <FilterBar
          filters={[
            {
              key: "status",
              label: "Status",
              options: [
                { value: "active", label: "Active" },
                { value: "archived", label: "Archived" },
              ],
            },
            { key: "type", label: "Types", options: PROPERTY_TYPE_OPTIONS },
          ]}
          activeFilters={table.activeFilters}
          activeFilterCount={table.activeFilterCount}
          onToggleOption={table.toggleFilterOption}
          onClearAll={table.clearAllFilters}
          searchInput={
            <SearchInput value={table.searchValue} onChange={table.onSearchChange} onClear={table.clearSearch} placeholder="Search by name, address or ZIP..." />
          }
        />
        <DataTable
          columns={columns}
          rows={rows}
          currentSort={params.sort}
          onSort={table.toggleSort}
          onRowClick={(p) => router.push(`/lt/properties/${p.id}`)}
          info={info}
          onPageChange={table.goToPage}
          onPerPageChange={table.setPerPage}
          noun="properties"
          pending={table.pending}
          empty={{
            message: table.searchValue || table.activeFilterCount ? "No properties match your search." : "No properties yet.",
            action: can.create ? <Button onClick={() => setForm({ open: true, property: null })}>Add a property</Button> : undefined,
          }}
        />
      </div>
      {form.open && <PropertyFormSheet key={form.property?.id ?? "new"} property={form.property} open={form.open} onOpenChange={(open) => setForm((f) => ({ ...f, open }))} />}
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm?.op === "archive" ? "Archive property" : "Restore property"}
        description={
          confirm?.op === "archive" ? (
            <>
              Archive <span className="font-medium">{confirm.row.name}</span>? It is hidden from pickers but its history is kept. You can restore it later.
            </>
          ) : (
            <>
              Restore <span className="font-medium">{confirm?.row.name}</span>?
            </>
          )
        }
        confirmLabel={confirm?.op === "archive" ? "Archive" : "Restore"}
        destructive={confirm?.op === "archive"}
        pending={pending}
        onConfirm={() => confirm && submit(() => propertyStatusAction(confirm.row.id, confirm.op))}
      />
    </>
  );
}
