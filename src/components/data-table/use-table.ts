"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";

type Params = Record<string, string>;
const RESERVED = new Set(["sort", "search", "per_page", "page"]);

/**
 * Adapted from OpenKOS (Apache-2.0) useTable: list state lives in the URL
 * (sort "col"/"-col", search, per_page, page, comma-separated filters).
 */
export function useTable({ params, defaults = {} }: { params: Params; defaults?: Params }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [searchValue, setSearchValue] = useState(params.search ?? "");
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (debounce.current) clearTimeout(debounce.current);
  }, []);

  const navigate = useCallback(
    (overrides: Params) => {
      const merged = { ...params, ...overrides };
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(merged)) {
        if (v !== "" && defaults[k] !== v) qs.set(k, v);
      }
      const s = qs.toString();
      startTransition(() => router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false }));
    },
    [params, defaults, pathname, router],
  );

  const onSearchChange = (value: string) => {
    setSearchValue(value);
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => navigate({ search: value, page: "" }), 300);
  };

  const clearSearch = () => {
    if (debounce.current) clearTimeout(debounce.current);
    setSearchValue("");
    navigate({ search: "", page: "" });
  };

  const toggleSort = (column: string) => {
    const current = params.sort ?? "";
    navigate({ sort: current === column ? `-${column}` : column, page: "" });
  };

  const toggleFilterOption = (key: string, value: string) => {
    const parts = params[key] ? params[key].split(",") : [];
    const next = parts.includes(value) ? parts.filter((p) => p !== value) : [...parts, value];
    navigate({ [key]: next.join(","), page: "" });
  };

  const clearAllFilters = () => {
    const cleared: Params = { page: "" };
    for (const k of Object.keys(params)) if (!RESERVED.has(k)) cleared[k] = "";
    navigate(cleared);
  };

  const activeFilters: Params = {};
  for (const [k, v] of Object.entries(params)) if (!RESERVED.has(k) && v) activeFilters[k] = v;

  return {
    pending,
    navigate,
    searchValue,
    onSearchChange,
    clearSearch,
    toggleSort,
    goToPage: (page: number) => navigate({ page: String(page) }),
    setPerPage: (n: number) => navigate({ per_page: String(n), page: "" }),
    toggleFilterOption,
    clearAllFilters,
    activeFilters,
    activeFilterCount: Object.keys(activeFilters).length,
  };
}
