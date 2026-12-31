/*
 * URL-driven list card and table for the Short-Term module. Adapted from Openfront Rental's
 * ListSection and DataTable (MIT): view tabs, search, empty and filtered states, a result
 * summary and a pager; columns hide by the table's own width and reappear as sub-lines.
 */
import { ChevronLeft, ChevronRight, Search, SearchX } from "lucide-react";
import Form from "next/form";
import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Dot, EmptyState, type Tone } from "./ui";

export function listHref(base: string, params: Record<string, string | null | undefined>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v && !(k === "view" && v === "all") && !(k === "page" && v === "1")) q.set(k, v);
  const s = q.toString();
  return s ? `${base}?${s}` : base;
}

export type ViewTab = { id: string; label: string; count?: number; tone?: Tone };

function ViewTabs({ base, tabs, view, q, preserve }: { base: string; tabs: ViewTab[]; view: string; q: string; preserve?: Record<string, string | null | undefined> }) {
  return (
    <nav aria-label="Views" className="-mb-px flex min-w-0 gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {tabs.map((t) => {
        const active = t.id === view;
        return (
          <Link
            key={t.id}
            href={listHref(base, { ...preserve, view: t.id, q })}
            aria-current={active ? "page" : undefined}
            scroll={false}
            className={cn("inline-flex h-11 shrink-0 items-center gap-2 rounded-t-md border-b-2 px-3 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset", active ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:border-border hover:text-foreground")}
          >
            {t.tone && t.count ? <Dot tone={t.tone} /> : null}
            {t.label}
            {t.count != null && <span className={cn("text-xs leading-[18px] font-medium tabular-nums", active ? "text-foreground" : "text-muted-foreground")}>{t.count}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

function SearchField({ base, q, view, preserve, placeholder }: { base: string; q: string; view: string; preserve?: Record<string, string | null | undefined>; placeholder: string }) {
  const hidden = Object.entries({ ...preserve, view }).filter(([, v]) => v && v !== "all") as [string, string][];
  return (
    <Form action={base} role="search" className="relative w-full sm:w-72">
      {hidden.map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input key={q} type="search" name="q" defaultValue={q} placeholder={placeholder} aria-label={placeholder} className="h-9 rounded-lg bg-background pr-3 pl-9 text-sm" />
    </Form>
  );
}

function Pager({ page, pageCount, hrefFor }: { page: number; pageCount: number; hrefFor: (p: number) => string }) {
  if (pageCount <= 1) return null;
  const btn = (p: number | null, label: string, icon: ReactNode) =>
    p ? (
      <Button asChild size="icon" variant="outline" className="size-7 max-md:size-11">
        <Link href={hrefFor(p)} aria-label={label}>
          {icon}
        </Link>
      </Button>
    ) : (
      <span aria-disabled className="grid size-7 place-items-center rounded-md border bg-background/50 text-muted-foreground/40 max-md:size-11">
        {icon}
        <span className="sr-only">{label}</span>
      </span>
    );
  return (
    <nav aria-label="Pagination" className="flex shrink-0 items-center gap-1.5">
      {btn(page > 1 ? page - 1 : null, "Previous page", <ChevronLeft className="size-4" aria-hidden />)}
      <span className="min-w-20 text-center tabular-nums">
        Page {page} of {pageCount}
      </span>
      {btn(page < pageCount ? page + 1 : null, "Next page", <ChevronRight className="size-4" aria-hidden />)}
    </nav>
  );
}

export function ListSection({
  base,
  tabs,
  view,
  q,
  placeholder,
  noun,
  total,
  visible,
  empty,
  children,
  footer,
  toolbar,
  preserve,
  page,
}: {
  base: string;
  tabs?: ViewTab[];
  view: string;
  q: string;
  placeholder?: string;
  noun: { one: string; many: string };
  total: number;
  visible: number;
  empty: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  toolbar?: ReactNode;
  preserve?: Record<string, string | null | undefined>;
  page?: { page: number; pageCount: number; start: number; end: number };
}) {
  const filtered = !!q || view !== "all" || Object.values(preserve ?? {}).some((v) => v && v !== "all");
  const paged = page && page.pageCount > 1 ? page : null;
  const body =
    visible > 0 ? children : total === 0 && !filtered ? empty : (
      <EmptyState icon={SearchX} title={`No ${noun.many} match`} description={q ? <>Nothing in this view matches “{q}”.</> : "Nothing is in this view right now."} action={<Button asChild variant="outline" size="sm"><Link href={base}>Clear filters</Link></Button>} />
    );
  const summary =
    visible > 0 && (filtered || paged) ? (
      <span className="flex flex-wrap items-center gap-x-2">
        <span>
          Showing {paged ? <span className="font-medium text-foreground tabular-nums">{paged.start}–{paged.end}</span> : visible}
          {paged ? ` of ${visible}` : ""}
          {filtered ? ` of ${total} ${total === 1 ? noun.one : noun.many}` : ` ${noun.many}`}
        </span>
        {filtered && (
          <Link href={base} className="tap font-medium text-foreground underline-offset-4 hover:underline">
            Clear filters
          </Link>
        )}
      </span>
    ) : null;
  return (
    <section className="min-w-0 overflow-hidden rounded-xl border bg-card shadow-xs">
      <div className="flex flex-col-reverse gap-2 border-b px-2 pt-3 sm:flex-row sm:items-end sm:justify-between sm:gap-4 sm:px-3 sm:pt-1.5">
        {tabs?.length ? <ViewTabs base={base} tabs={tabs} view={view} q={q} preserve={preserve} /> : <span />}
        <div className="flex flex-wrap items-center gap-2 px-2 sm:px-0 sm:pb-2">
          {toolbar}
          {placeholder && <SearchField base={base} q={q} view={view} preserve={preserve} placeholder={placeholder} />}
        </div>
      </div>
      {body}
      {(summary || footer || paged) && (
        <footer className="flex flex-col gap-2 border-t bg-muted/30 px-4 py-2.5 text-xs leading-5 text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <div className="min-w-0 space-y-0.5">
            {summary}
            {footer && <p>{footer}</p>}
          </div>
          {paged && <Pager page={paged.page} pageCount={paged.pageCount} hrefFor={(p) => listHref(base, { ...preserve, view, q, page: String(p) })} />}
        </footer>
      )}
    </section>
  );
}

type Breakpoint = "sm" | "md" | "lg" | "xl";
const hiddenBelow: Record<Breakpoint, string> = { sm: "hidden @2xl:table-cell", md: "hidden @[52rem]:table-cell", lg: "hidden @5xl:table-cell", xl: "hidden @7xl:table-cell" };

export type Column<T> = { id: string; header: ReactNode; cell: (row: T) => ReactNode; align?: "left" | "right"; hideBelow?: Breakpoint };

/** `stack`: with three columns or more, a phone gives the first one a line of its own and puts the rest under it. */
export function DataTable<T>({ rows, columns, getKey, caption, stack }: { rows: T[]; columns: Column<T>[]; getKey: (row: T) => string; caption?: string; stack?: boolean }) {
  const primary = columns[0]?.id;
  return (
    <div className="@container relative min-w-0 overflow-x-auto">
      <table role="table" className={cn("w-full border-collapse text-sm [&_tbody_tr:last-child>td]:border-b-0", stack && "@max-xl:block @max-xl:[&_tbody]:block @max-xl:[&_thead]:hidden")}>
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.id} scope="col" className={cn("h-9 border-b bg-muted/40 px-4 text-xs font-medium whitespace-nowrap text-muted-foreground", c.align === "right" ? "text-right" : "text-left", c.hideBelow && hiddenBelow[c.hideBelow])}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((r) => (
            <tr role="row" key={getKey(r)} className={cn("relative transition-colors hover:bg-muted/40", stack && "@max-xl:flex @max-xl:flex-wrap @max-xl:items-center @max-xl:justify-between @max-xl:border-b @max-xl:py-3 @max-xl:last:border-b-0")}>
              {columns.map((c) => (
                <td role="cell" key={c.id} className={cn("border-b px-4 py-3 align-middle", c.id === primary && "@max-2xl:w-full @max-2xl:max-w-0", stack && "@max-xl:border-b-0 @max-xl:py-0", stack && c.id === primary && "@max-xl:max-w-none @max-xl:basis-full @max-xl:pb-2", c.align === "right" ? "text-right tabular-nums" : "text-left", c.hideBelow && hiddenBelow[c.hideBelow])}>
                  {c.cell(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
