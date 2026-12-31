"use client";

import { useState, type ReactNode } from "react";
import { Check, ChevronsUpDown, Filter, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export type FilterMeta = { key: string; label: string; options: { value: string; label: string }[] };

function SelectFilter({ filter, selected, onToggle }: { filter: FilterMeta; selected: string[]; onToggle: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const labels = selected
    .map((v) => filter.options.find((o) => o.value === v)?.label)
    .filter(Boolean)
    .join(", ");
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" role="combobox" aria-expanded={open} className="w-full justify-between bg-card font-normal md:w-48">
          <span className="truncate">{labels || `All ${filter.label}`}</span>
          <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-56 bg-card p-0" align="start">
        <Command>
          <CommandInput placeholder={`Search ${filter.label}...`} />
          <CommandList>
            <CommandEmpty>No options found.</CommandEmpty>
            <CommandGroup>
              {filter.options.map((o) => (
                <CommandItem key={o.value} value={o.label} onSelect={() => onToggle(o.value)}>
                  <Check className={`mr-2 size-4 ${selected.includes(o.value) ? "opacity-100" : "opacity-0"}`} />
                  {o.label}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

// Adapted from OpenKOS (Apache-2.0): search + toggleable filter panel + removable chips.
export function FilterBar({
  filters,
  activeFilters,
  activeFilterCount,
  onToggleOption,
  onClearAll,
  searchInput,
}: {
  filters: FilterMeta[];
  activeFilters: Record<string, string>;
  activeFilterCount: number;
  onToggleOption: (key: string, value: string) => void;
  onClearAll: () => void;
  searchInput?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const selected = (key: string) => (activeFilters[key] ? activeFilters[key].split(",") : []);
  const chips = Object.entries(activeFilters).flatMap(([key, value]) => {
    const f = filters.find((x) => x.key === key);
    return value.split(",").map((v) => ({
      key: `${key}-${v}`,
      display: `${f?.label ?? key}: ${f?.options.find((o) => o.value === v)?.label ?? v}`,
      onRemove: () => onToggleOption(key, v),
    }));
  });

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        {searchInput && <div className="min-w-0 flex-1">{searchInput}</div>}
        <Button
          variant={open ? "default" : "outline"}
          size="icon"
          className={`relative shrink-0 ${open ? "" : "bg-card"}`}
          onClick={() => setOpen((v) => !v)}
          aria-label="Toggle filters"
          aria-expanded={open}
        >
          <Filter className="size-4" />
          {activeFilterCount > 0 && (
            <span className="absolute -top-1.5 -right-1.5 flex size-4 items-center justify-center rounded-full bg-primary text-xs font-medium text-primary-foreground">
              {activeFilterCount}
            </span>
          )}
        </Button>
      </div>

      {open && (
        <div className="mt-3 rounded-lg border bg-card p-4">
          <div className="flex flex-wrap gap-3">
            {filters.map((f) => (
              <div key={f.key} className="min-w-0 max-md:w-full">
                <p className="mb-1.5 text-xs font-medium tracking-wider text-muted-foreground">{f.label}</p>
                <SelectFilter filter={f} selected={selected(f.key)} onToggle={(v) => onToggleOption(f.key, v)} />
              </div>
            ))}
          </div>
        </div>
      )}

      {chips.length > 0 && (
        <div className="mt-3 flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {chips.map((chip) => (
              <Badge key={chip.key} variant="secondary" className="gap-1">
                {chip.display}
                <button type="button" aria-label={`Remove ${chip.display} filter`} onClick={chip.onRemove} className="relative ml-0.5 after:absolute after:-inset-3 hover:text-foreground">
                  <X className="size-3" />
                </button>
              </Badge>
            ))}
          </div>
          <Button variant="ghost" size="sm" onClick={onClearAll} className="shrink-0 text-xs">
            Clear all
          </Button>
        </div>
      )}
    </div>
  );
}
