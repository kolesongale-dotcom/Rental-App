"use client";

import { ChevronDown, ChevronsUpDown, ChevronUp } from "lucide-react";

// Adapted from OpenKOS (Apache-2.0).
export function SortHeader({
  column,
  label,
  currentSort,
  onToggle,
  className,
}: {
  column: string;
  label: string;
  currentSort: string;
  onToggle: (column: string) => void;
  className?: string;
}) {
  const asc = currentSort === column;
  const desc = currentSort === `-${column}`;
  return (
    <th className={`px-4 py-3 font-medium ${className ?? ""}`} aria-sort={asc ? "ascending" : desc ? "descending" : "none"}>
      <button type="button" className="tap flex items-center gap-1 select-none hover:text-foreground" onClick={() => onToggle(column)}>
        {label}
        {asc ? (
          <ChevronUp className="size-3.5" />
        ) : desc ? (
          <ChevronDown className="size-3.5" />
        ) : (
          <ChevronsUpDown className="size-3.5 opacity-40" />
        )}
      </button>
    </th>
  );
}
