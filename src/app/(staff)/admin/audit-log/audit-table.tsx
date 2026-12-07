"use client";

import { DataTable, type TableColumn } from "@/components/data-table";
import type { PageInfo } from "@/components/data-table/pagination";
import { SearchInput } from "@/components/data-table/search-input";
import { useTable } from "@/components/data-table/use-table";
import { Heading } from "@/components/shared/heading";
import { formatDateTime } from "@/components/shared/format";

type Row = { id: string; createdAt: string; action: string; actor: string; target: string; ip: string };

export function AuditTable({ rows, info, params }: { rows: Row[]; info: PageInfo; params: Record<string, string> }) {
  const table = useTable({ params, defaults: { sort: "-created_at", per_page: "15", page: "1" } });
  const columns: TableColumn<Row>[] = [
    { key: "created_at", label: "When", sortable: true, className: "whitespace-nowrap text-muted-foreground tabular-nums", render: (r) => formatDateTime(r.createdAt) },
    { key: "action", label: "Action", render: (r) => <span className="font-mono text-xs">{r.action}</span> },
    { key: "actor", label: "By", className: "font-medium" },
    { key: "target", label: "Target", className: "text-muted-foreground" },
    { key: "ip", label: "IP", className: "font-mono text-xs text-muted-foreground" },
  ];
  return (
    <div className="workspace-enter flex h-full flex-1 flex-col gap-4 overflow-x-auto rounded-xl p-4">
      <Heading title="Audit log" description="Sign-ins, access changes and other sensitive actions" />
      <SearchInput value={table.searchValue} onChange={table.onSearchChange} onClear={table.clearSearch} placeholder="Filter by action, e.g. users." />
      <DataTable
        columns={columns}
        rows={rows}
        currentSort={params.sort}
        onSort={table.toggleSort}
        info={info}
        onPageChange={table.goToPage}
        onPerPageChange={table.setPerPage}
        noun="entries"
        pending={table.pending}
        empty={{ message: "No entries yet." }}
      />
    </div>
  );
}
