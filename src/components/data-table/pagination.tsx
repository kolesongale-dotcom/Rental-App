"use client";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export type PageInfo = { total: number; page: number; perPage: number; lastPage: number; from: number; to: number };

function pageWindow(page: number, last: number) {
  const start = Math.max(1, Math.min(page - 3, last - 6));
  const end = Math.min(last, start + 6);
  return Array.from({ length: end - start + 1 }, (_, i) => start + i);
}

// Adapted from OpenKOS (Apache-2.0).
export function DataTablePagination({
  info,
  onPageChange,
  onPerPageChange,
  noun,
}: {
  info: PageInfo;
  onPageChange: (page: number) => void;
  onPerPageChange: (n: number) => void;
  noun: string;
}) {
  return (
    <div className="flex flex-col gap-3 border-t px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center justify-between gap-4">
        <p className="text-muted-foreground">
          Showing {info.from} to {info.to} of {info.total} {noun}
        </p>
        <div className="flex shrink-0 items-center gap-2">
          <span className="text-xs text-muted-foreground max-sm:sr-only">Per page</span>
          <Select value={String(info.perPage)} onValueChange={(v) => onPerPageChange(Number(v))}>
            <SelectTrigger className="h-8 w-16 text-xs" aria-label="Rows per page">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[10, 15, 25, 50].map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <nav className="flex items-center gap-1" aria-label="Pagination">
        <Button variant="outline" size="sm" disabled={info.page <= 1} onClick={() => onPageChange(info.page - 1)}>
          Previous
        </Button>
        <span className="flex-1 text-center tabular-nums sm:hidden">
          Page {info.page} of {info.lastPage}
        </span>
        {pageWindow(info.page, info.lastPage).map((n) => (
          <Button
            key={n}
            variant={n === info.page ? "default" : "outline"}
            size="sm"
            className="max-sm:hidden"
            aria-current={n === info.page ? "page" : undefined}
            onClick={() => onPageChange(n)}
          >
            {n}
          </Button>
        ))}
        <Button variant="outline" size="sm" disabled={info.page >= info.lastPage} onClick={() => onPageChange(info.page + 1)}>
          Next
        </Button>
      </nav>
    </div>
  );
}
