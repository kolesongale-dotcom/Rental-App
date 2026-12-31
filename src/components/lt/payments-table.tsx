"use client";

import { useRouter } from "next/navigation";
import { DataTable, type TableColumn } from "@/components/data-table";
import { FilterBar, type FilterMeta } from "@/components/data-table/filter-bar";
import type { PageInfo } from "@/components/data-table/pagination";
import { SearchInput } from "@/components/data-table/search-input";
import { useTable } from "@/components/data-table/use-table";
import { StatusBadge } from "@/components/shared/status-badge";
import { formatISODate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import type { PaymentRow } from "@/server/lt/payments";
import { methodText, PAYMENT_RECORD_STATUS_FILTER } from "./lease-format";

export const paymentHref = (p: Pick<PaymentRow, "id">) => `/lt/payments/${p.id}`;

/** Payments list: company-wide (/lt/payments) and the lease Payments tab. */
export function PaymentsTable({
  rows,
  info,
  params,
  filters = [PAYMENT_RECORD_STATUS_FILTER],
  showLease = true,
  emptyMessage = "No payments recorded yet.",
}: {
  rows: PaymentRow[];
  info: PageInfo;
  params: Record<string, string>;
  filters?: FilterMeta[];
  showLease?: boolean;
  emptyMessage?: string;
}) {
  const router = useRouter();
  const table = useTable({ params, defaults: { sort: "-received", per_page: "15", page: "1" } });
  const columns: TableColumn<PaymentRow>[] = [
    { key: "number", label: "Receipt", sortable: true, className: "font-mono text-xs whitespace-nowrap" },
    { key: "received", label: "Received", sortable: true, className: "whitespace-nowrap tabular-nums", render: (p) => formatISODate(p.receivedOn) },
    {
      key: "_who", main: true,
      label: showLease ? "Paid by / Unit" : "Paid by",
      render: (p) => (
        <div className="min-w-0">
          <p className="truncate font-medium">{p.tenant?.name ?? "—"}</p>
          {showLease && (
            <p className="truncate text-xs text-muted-foreground">
              {p.property.name} · {p.unit.name}
            </p>
          )}
        </div>
      ),
    },
    { key: "method", label: "Method", sortable: true, className: "whitespace-nowrap text-muted-foreground", render: (p) => methodText(p) },
    {
      key: "_invoices",
      label: "Applied to",
      className: "font-mono text-xs text-muted-foreground",
      render: (p) => (p.invoices.length > 2 ? `${p.invoices[0].number} +${p.invoices.length - 1}` : p.invoices.map((i) => i.number).join(", ")),
    },
    {
      key: "amount",
      label: "Amount",
      sortable: true,
      className: "text-right tabular-nums",
      render: (p) => <span className={p.status === "void" || p.status === "rejected" ? "text-muted-foreground line-through" : undefined}>{formatCents(p.amountCents)}</span>,
    },
    { key: "status", label: "Status", sortable: true, render: (p) => <StatusBadge domain="payment" value={p.status} /> },
  ];
  return (
    <div className="flex flex-col gap-4">
      <FilterBar
        filters={filters}
        activeFilters={table.activeFilters}
        activeFilterCount={table.activeFilterCount}
        onToggleOption={table.toggleFilterOption}
        onClearAll={table.clearAllFilters}
        searchInput={
          <SearchInput value={table.searchValue} onChange={table.onSearchChange} onClear={table.clearSearch} placeholder="Search by receipt, tenant, check or invoice..." />
        }
      />
      <DataTable
        columns={columns}
        rows={rows}
        currentSort={params.sort}
        onSort={table.toggleSort}
        onRowClick={(p) => router.push(paymentHref(p))}
        info={info}
        onPageChange={table.goToPage}
        onPerPageChange={table.setPerPage}
        noun="payments"
        pending={table.pending}
        empty={{ message: table.searchValue || table.activeFilterCount ? "No payments match your search." : emptyMessage }}
      />
    </div>
  );
}
