"use client";

import type { ReactNode } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { SortHeader } from "./sort-header";
import { DataTablePagination, type PageInfo } from "./pagination";

export type TableColumn<T> = {
  key: string;
  label: string;
  sortable?: boolean;
  className?: string;
  render?: (row: T) => ReactNode;
};

// Adapted from OpenKOS (Apache-2.0): DataTable with sort headers, keyboard rows, pagination.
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
  return (
    <div
      className="overflow-x-auto rounded-lg border bg-card text-card-foreground shadow-xs transition-opacity data-[pending=true]:opacity-60"
      data-pending={pending ? "true" : undefined}
      aria-busy={pending || undefined}
    >
      <table className="w-full text-sm">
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
        <tbody>
          {rows.map((row) => {
            const interactive = Boolean(onRowClick);
            return (
              <tr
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
                  <td key={col.key} className={`px-4 py-3 ${col.className ?? ""}`}>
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
