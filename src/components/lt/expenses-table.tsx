"use client";

import { useState } from "react";
import { Ban, EllipsisVertical, FileText, Pause, Pencil, Play, Plus, Repeat, Square, Tags } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { DataTable, type TableColumn } from "@/components/data-table";
import { FilterBar, type FilterMeta } from "@/components/data-table/filter-bar";
import type { PageInfo } from "@/components/data-table/pagination";
import { SearchInput } from "@/components/data-table/search-input";
import { useTable } from "@/components/data-table/use-table";
import { StatusBadge } from "@/components/shared/status-badge";
import { formatISODate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { everyText } from "@/lib/expenses/recurrence";
import type { ExpenseFormDeps, ExpenseRow, RecurringRow } from "@/server/lt/expenses";
import { CategoriesSheet, ExpenseSheet, RecurringSheet, RecurringStateDialog, VoidExpenseDialog } from "./expense-sheets";

// Adapted from OpenKOS (Apache-2.0): expenses index and recurring expenses pages.

type Category = Parameters<typeof CategoriesSheet>[0]["categories"][number];

export function ExpenseHeaderActions({ deps, categories, view }: { deps: ExpenseFormDeps; categories: Category[]; view: "expenses" | "recurring" }) {
  const [open, setOpen] = useState<"expense" | "recurring" | "categories" | null>(null);
  return (
    <div className="flex flex-wrap gap-2">
      {deps.can.update && (
        <Button variant="outline" onClick={() => setOpen("categories")}>
          <Tags className="size-4" /> Categories
        </Button>
      )}
      {deps.can.create && (
        <Button variant={view === "recurring" ? "default" : "outline"} onClick={() => setOpen("recurring")}>
          <Repeat className="size-4" /> Add Recurring Bill
        </Button>
      )}
      {deps.can.create && view === "expenses" && (
        <Button onClick={() => setOpen("expense")}>
          <Plus className="size-4" /> Record Expense
        </Button>
      )}
      {open === "expense" && <ExpenseSheet deps={deps} open onOpenChange={(o) => !o && setOpen(null)} />}
      {open === "recurring" && <RecurringSheet deps={deps} open onOpenChange={(o) => !o && setOpen(null)} />}
      {open === "categories" && <CategoriesSheet categories={categories} open onOpenChange={(o) => !o && setOpen(null)} />}
    </div>
  );
}

function RowMenu({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
        <Button variant="ghost" size="icon" className="size-8" aria-label={label}>
          <EllipsisVertical className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ExpensesTable({ rows, info, params, filters, deps, emptyMessage }: { rows: ExpenseRow[]; info: PageInfo; params: Record<string, string>; filters: FilterMeta[]; deps: ExpenseFormDeps; emptyMessage: string }) {
  const table = useTable({ params, defaults: { sort: "-date", per_page: "15", page: "1" } });
  const [action, setAction] = useState<{ row: ExpenseRow; kind: "edit" | "void" } | null>(null);
  const columns: TableColumn<ExpenseRow>[] = [
    { key: "date", label: "Date", sortable: true, className: "whitespace-nowrap tabular-nums", render: (e) => formatISODate(e.incurredOn) },
    {
      key: "property",
      label: "Property",
      sortable: true,
      render: (e) => (
        <div className="min-w-0">
          <p className="truncate">{e.property.name}</p>
          {e.unit && <p className="truncate text-xs text-muted-foreground">{e.unit.name}</p>}
        </div>
      ),
    },
    { key: "category", label: "Category", sortable: true, className: "text-muted-foreground", render: (e) => e.category.name },
    {
      key: "vendor",
      main: true,
      label: "Paid to",
      sortable: true,
      render: (e) => (
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 truncate font-medium">
            {e.vendor ?? "—"}
            {e.recurring && <Repeat className="size-3.5 shrink-0 text-muted-foreground" aria-label="Recurring bill" />}
          </p>
          {e.description && <p className="truncate text-xs text-muted-foreground">{e.description}</p>}
        </div>
      ),
    },
    {
      key: "amount",
      label: "Amount",
      sortable: true,
      className: "text-right whitespace-nowrap tabular-nums",
      render: (e) => <span className={e.status === "voided" ? "text-muted-foreground line-through" : "font-medium"}>{formatCents(e.amountCents)}</span>,
    },
    { key: "_status", label: "Status", render: (e) => <StatusBadge domain="expense" value={e.status} /> },
    {
      key: "_receipt",
      label: "Receipt",
      render: (e) =>
        e.receipts.length ? (
          <a
            href={`/api/files/${e.receipts[0].fileId}`}
            target="_blank"
            rel="noopener"
            onClick={(ev) => ev.stopPropagation()}
            className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            aria-label={`View receipt${e.receipts.length > 1 ? ` (${e.receipts.length} files)` : ""}`}
          >
            <FileText className="size-4" />
          </a>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: "_actions",
      label: "",
      className: "w-12",
      render: (e) =>
        e.status === "active" && (deps.can.update || deps.can.void) ? (
          <RowMenu label={`Actions for ${formatCents(e.amountCents)} on ${formatISODate(e.incurredOn)}`}>
            {deps.can.update && (
              <DropdownMenuItem onSelect={() => setAction({ row: e, kind: "edit" })}>
                <Pencil className="size-4" /> Edit
              </DropdownMenuItem>
            )}
            {deps.can.void && (
              <DropdownMenuItem variant="destructive" onSelect={() => setAction({ row: e, kind: "void" })}>
                <Ban className="size-4" /> Void
              </DropdownMenuItem>
            )}
          </RowMenu>
        ) : e.status === "voided" && e.voidReason ? (
          <span className="sr-only">Voided: {e.voidReason}</span>
        ) : null,
    },
  ];
  return (
    <>
      <FilterBar
        filters={filters}
        activeFilters={table.activeFilters}
        activeFilterCount={table.activeFilterCount}
        onToggleOption={table.toggleFilterOption}
        onClearAll={table.clearAllFilters}
        searchInput={<SearchInput value={table.searchValue} onChange={table.onSearchChange} onClear={table.clearSearch} placeholder="Search paid to, what for, number..." />}
      />
      <DataTable
        columns={columns}
        rows={rows}
        currentSort={params.sort}
        onSort={table.toggleSort}
        onRowClick={deps.can.update ? (e) => e.status === "active" && setAction({ row: e, kind: "edit" }) : undefined}
        info={info}
        onPageChange={table.goToPage}
        onPerPageChange={table.setPerPage}
        noun="expenses"
        pending={table.pending}
        empty={{ message: table.searchValue || table.activeFilterCount ? "No expenses match your filters." : emptyMessage }}
      />
      {action?.kind === "edit" && <ExpenseSheet deps={deps} expense={action.row} open onOpenChange={(o) => !o && setAction(null)} />}
      {action?.kind === "void" && <VoidExpenseDialog expense={action.row} open onOpenChange={(o) => !o && setAction(null)} />}
    </>
  );
}

export function RecurringTable({ rows, info, params, filters, deps }: { rows: RecurringRow[]; info: PageInfo; params: Record<string, string>; filters: FilterMeta[]; deps: ExpenseFormDeps }) {
  const table = useTable({ params, defaults: { sort: "next", per_page: "15", page: "1" } });
  const [action, setAction] = useState<{ row: RecurringRow; kind: "edit" | "pause" | "resume" | "end" } | null>(null);
  const columns: TableColumn<RecurringRow>[] = [
    {
      key: "vendor",
      label: "Bill",
      sortable: true,
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate font-medium">{r.vendor ?? r.category.name}</p>
          <p className="truncate text-xs text-muted-foreground">{[r.category.name, r.description].filter(Boolean).join(" · ")}</p>
        </div>
      ),
    },
    {
      key: "property",
      label: "Property",
      sortable: true,
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate">{r.property.name}</p>
          {r.unit && <p className="truncate text-xs text-muted-foreground">{r.unit.name}</p>}
        </div>
      ),
    },
    { key: "_every", label: "Repeats", className: "whitespace-nowrap text-muted-foreground", render: (r) => everyText(r.everyCount, r.everyUnit) },
    { key: "amount", label: "Amount", sortable: true, className: "text-right whitespace-nowrap tabular-nums font-medium", render: (r) => formatCents(r.amountCents) },
    {
      key: "next",
      label: "Next date",
      sortable: true,
      className: "whitespace-nowrap tabular-nums",
      render: (r) => (r.state === "active" && r.nextDueOn ? formatISODate(r.nextDueOn) : <span className="text-muted-foreground">—</span>),
    },
    { key: "_recorded", label: "Recorded", className: "text-muted-foreground tabular-nums", render: (r) => r.recorded },
    { key: "_state", label: "Status", render: (r) => <StatusBadge domain="recurring" value={r.state} /> },
    {
      key: "_actions",
      label: "",
      className: "w-12",
      render: (r) =>
        deps.can.update ? (
          <RowMenu label={`Actions for ${r.vendor ?? r.category.name}`}>
            <DropdownMenuItem onSelect={() => setAction({ row: r, kind: "edit" })}>
              <Pencil className="size-4" /> Edit
            </DropdownMenuItem>
            {r.state === "active" && (
              <DropdownMenuItem onSelect={() => setAction({ row: r, kind: "pause" })}>
                <Pause className="size-4" /> Pause
              </DropdownMenuItem>
            )}
            {r.state === "paused" && (
              <DropdownMenuItem onSelect={() => setAction({ row: r, kind: "resume" })}>
                <Play className="size-4" /> Resume
              </DropdownMenuItem>
            )}
            <DropdownMenuItem variant="destructive" onSelect={() => setAction({ row: r, kind: "end" })}>
              <Square className="size-4" /> End
            </DropdownMenuItem>
          </RowMenu>
        ) : null,
    },
  ];
  return (
    <>
      <FilterBar
        filters={filters}
        activeFilters={table.activeFilters}
        activeFilterCount={table.activeFilterCount}
        onToggleOption={table.toggleFilterOption}
        onClearAll={table.clearAllFilters}
        searchInput={<SearchInput value={table.searchValue} onChange={table.onSearchChange} onClear={table.clearSearch} placeholder="Search bills..." />}
      />
      <DataTable
        columns={columns}
        rows={rows}
        currentSort={params.sort}
        onSort={table.toggleSort}
        onRowClick={deps.can.update ? (r) => setAction({ row: r, kind: "edit" }) : undefined}
        info={info}
        onPageChange={table.goToPage}
        onPerPageChange={table.setPerPage}
        noun="bills"
        pending={table.pending}
        empty={{ message: table.searchValue || table.activeFilterCount ? "No bills match your filters." : "No recurring bills yet. Add insurance, lawn care or other bills that repeat." }}
      />
      {action?.kind === "edit" && <RecurringSheet deps={deps} bill={action.row} open onOpenChange={(o) => !o && setAction(null)} />}
      {action && action.kind !== "edit" && <RecurringStateDialog bill={action.row} action={action.kind} open onOpenChange={(o) => !o && setAction(null)} />}
    </>
  );
}
