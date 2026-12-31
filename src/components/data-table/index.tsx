"use client";

import type { ReactNode } from "react";
import { ArrowDownNarrowWide, ArrowUpNarrowWide } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/empty-state";
import { SortHeader } from "./sort-header";
import { DataTablePagination, type PageInfo } from "./pagination";

export type TableColumn<T> = {
  key: string;
  label: string;
  sortable?: boolean;
  className?: string;
  /** The heading of the row's card on a phone. Defaults to the first column. */
  main?: boolean;
  render?: (row: T) => ReactNode;
};

/** Sorting on a phone or tablet, where the column headings are hidden. */
function PhoneSort<T>({ columns, currentSort, onSort }: { columns: TableColumn<T>[]; currentSort: string; onSort: (column: string) => void }) {
  const desc = currentSort.startsWith("-");
  const key = desc ? currentSort.slice(1) : currentSort;
  const Icon = desc ? ArrowDownNarrowWide : ArrowUpNarrowWide;
  const known = columns.some((c) => c.key === key);
  return (
    <div className="flex items-center gap-2 border-b bg-muted/50 px-3 py-1.5 @min-[56.5rem]/list:hidden">
      <label className="flex min-w-0 flex-1 items-center gap-2 text-sm text-muted-foreground">
        <span className="shrink-0">Sort by</span>
        <select value={known ? key : ""} onChange={(e) => onSort(e.target.value)} className="h-11 min-w-0 flex-1 rounded-md bg-transparent text-base font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {!known && <option value="">Default</option>}
          {columns.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      {known && (
        <Button type="button" variant="ghost" size="icon" onClick={() => onSort(key)} aria-label={desc ? "Sorted high to low. Reverse" : "Sorted low to high. Reverse"}>
          <Icon className="size-5" />
        </Button>
      )}
    </div>
  );
}

/*
 * Adapted from OpenKOS (Apache-2.0): DataTable with sort headers, keyboard rows, pagination.
 * With little room every row becomes a card (.stack-table in globals.css, D-089). The table roles are
 * spelled out because changing `display` on table parts makes browsers drop them.
 */
export function DataTable<T extends { id: string }>({
  columns,
  rows,
  currentSort = "",
  onSort,
  onRowClick,
  info,
  onPageChange,
  onPerPageChange,
  noun,
  empty,
  pending,
}: {
  columns: TableColumn<T>[];
  rows: T[];
  currentSort?: string;
  onSort?: (column: string) => void;
  onRowClick?: (row: T) => void;
  info?: PageInfo;
  onPageChange?: (page: number) => void;
  onPerPageChange?: (n: number) => void;
  noun?: string;
  empty?: { message: string; action?: ReactNode };
  pending?: boolean;
}) {
  if (rows.length === 0 && empty) return <EmptyState message={empty.message} action={empty.action} />;
  const mainKey = (columns.find((c) => c.main) ?? columns[0])?.key;
  const sortable = columns.filter((c) => c.sortable);
  return (
    <div
      className="stack-box overflow-x-auto rounded-lg border bg-card text-card-foreground shadow-xs transition-opacity data-[pending=true]:opacity-60"
      data-pending={pending ? "true" : undefined}
      aria-busy={pending || undefined}
    >
      {onSort && sortable.length > 1 && <PhoneSort columns={sortable} currentSort={currentSort} onSort={onSort} />}
      <table role="table" className="stack-table w-full text-sm">
        <thead>
          <tr className="border-b bg-muted/50 text-left text-muted-foreground">
            {columns.map((col) =>
              col.sortable && onSort ? (
                <SortHeader key={col.key} column={col.key} label={col.label} currentSort={currentSort} onToggle={onSort} />
              ) : (
                <th key={col.key} className={`px-4 py-3 font-medium ${col.className ?? ""}`}>
                  {col.label ? col.label : <span className="sr-only">Actions</span>}
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((row) => {
            const interactive = Boolean(onRowClick);
            return (
              <tr
                role="row"
                key={row.id}
                className={`border-b last:border-0 ${interactive ? "cursor-pointer outline-none hover:bg-muted/30 focus-visible:bg-muted/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset" : ""}`}
                tabIndex={interactive ? 0 : undefined}
                onClick={() => onRowClick?.(row)}
                onKeyDown={(e) => {
                  if (interactive && e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    onRowClick?.(row);
                  }
                }}
              >
                {columns.map((col) => (
                  <td
                    role="cell"
                    key={col.key}
                    data-label={col.key === mainKey ? undefined : col.label || undefined}
                    data-main={col.key === mainKey ? "" : undefined}
                    data-actions={col.label ? undefined : ""}
                    className={`px-4 py-3 ${col.className ?? ""}`}
                  >
                    {col.render ? col.render(row) : String((row as Record<string, unknown>)[col.key] ?? "")}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {info && onPageChange && onPerPageChange && noun && (
        <DataTablePagination info={info} onPageChange={onPageChange} onPerPageChange={onPerPageChange} noun={noun} />
      )}
    </div>
  );
}
