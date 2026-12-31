"use client";

import { useRouter } from "next/navigation";
import { DataTable, type TableColumn } from "@/components/data-table";
import { FilterBar, type FilterMeta } from "@/components/data-table/filter-bar";
import type { PageInfo } from "@/components/data-table/pagination";
import { SearchInput } from "@/components/data-table/search-input";
import { useTable } from "@/components/data-table/use-table";
import { StatusBadge } from "@/components/shared/status-badge";
import { formatISODate, formatRange } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import type { InvoiceRow } from "@/server/lt/invoices";
import { INVOICE_STATUS_FILTER } from "./lease-format";

export const invoiceHref = (i: Pick<InvoiceRow, "id" | "lease">) => `/lt/leases/${i.lease.id}/invoices/${i.id}`;

// Adapted from OpenKOS (Apache-2.0): lease invoices tab and the collection queue table.
export function InvoicesTable({
  rows,
  info,
  params,
  filters = [INVOICE_STATUS_FILTER],
  showLease = true,
  emptyMessage = "No invoices yet.",
}: {
  rows: InvoiceRow[];
  info: PageInfo;
  params: Record<string, string>;
  filters?: FilterMeta[];
  showLease?: boolean;
  emptyMessage?: string;
}) {
  const router = useRouter();
  const table = useTable({ params, defaults: { sort: "due_date", per_page: "15", page: "1" } });
  const columns: TableColumn<InvoiceRow>[] = [
    { key: "number", label: "Invoice", sortable: true, className: "font-mono text-xs whitespace-nowrap" },
    ...(showLease
      ? [
          {
            key: "_who", main: true,
            label: "Tenant / Unit",
            render: (i: InvoiceRow) => (
              <div className="min-w-0">
                <p className="truncate font-medium">{i.tenant?.name ?? "—"}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {i.property.name} · {i.unit.name}
                </p>
              </div>
            ),
          },
        ]
      : []),
    {
      key: "period",
      label: "For",
      sortable: true,
      className: "text-muted-foreground whitespace-nowrap",
      render: (i) => (i.periodStart && i.periodEnd ? formatRange(i.periodStart, i.periodEnd) : i.kind === "manual" ? "One-off charge" : "—"),
    },
    { key: "due_date", label: "Due", sortable: true, className: "whitespace-nowrap tabular-nums", render: (i) => formatISODate(i.dueDate) },
    { key: "total", label: "Amount", sortable: true, className: "text-right tabular-nums", render: (i) => formatCents(i.totalCents) },
    {
      key: "balance",
      label: "Outstanding",
      sortable: true,
      className: "text-right tabular-nums",
      render: (i) => (i.balanceCents > 0 ? formatCents(i.balanceCents) : <span className="text-muted-foreground">—</span>),
    },
    { key: "status", label: "Status", sortable: true, render: (i) => <StatusBadge domain="invoice" value={i.displayStatus} /> },
  ];
  return (
    <div className="flex flex-col gap-4">
      <FilterBar
        filters={filters}
        activeFilters={table.activeFilters}
        activeFilterCount={table.activeFilterCount}
        onToggleOption={table.toggleFilterOption}
        onClearAll={table.clearAllFilters}
        searchInput={<SearchInput value={table.searchValue} onChange={table.onSearchChange} onClear={table.clearSearch} placeholder="Search by invoice, tenant or unit..." />}
      />
      <DataTable
        columns={columns}
        rows={rows}
        currentSort={params.sort}
        onSort={table.toggleSort}
        onRowClick={(i) => router.push(invoiceHref(i))}
        info={info}
        onPageChange={table.goToPage}
        onPerPageChange={table.setPerPage}
        noun="invoices"
        pending={table.pending}
        empty={{ message: table.searchValue || table.activeFilterCount ? "No invoices match your search." : emptyMessage }}
      />
    </div>
  );
}
