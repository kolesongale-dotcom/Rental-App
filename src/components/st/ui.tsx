/*
 * Short-Term module UI kit. Adapted from Openfront Rental's platform UI (MIT): quiet page
 * headers, summary tiles that double as filters, rounded-xl cards and dot status badges.
 * Server-safe (no hooks).
 */
import type { LucideIcon } from "lucide-react";
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Info, OctagonAlert } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type Tone = "neutral" | "success" | "warning" | "danger" | "info";

export const toneDot: Record<Tone, string> = {
  neutral: "bg-zinc-400 ring-zinc-400/20 dark:bg-zinc-500",
  success: "bg-emerald-500 ring-emerald-500/20",
  warning: "bg-amber-500 ring-amber-500/25",
  danger: "bg-rose-500 ring-rose-500/20",
  info: "bg-sky-500 ring-sky-500/20",
};

export const toneText: Record<Tone, string> = {
  neutral: "text-foreground",
  success: "text-emerald-700 dark:text-emerald-400",
  warning: "text-amber-700 dark:text-amber-400",
  danger: "text-rose-700 dark:text-rose-400",
  info: "text-sky-700 dark:text-sky-400",
};

const toneSurface: Record<Tone, string> = {
  neutral: "border-border bg-muted/40 text-foreground",
  success: "border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-100",
  warning: "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100",
  danger: "border-rose-200 bg-rose-50 text-rose-950 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-100",
  info: "border-sky-200 bg-sky-50 text-sky-950 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-100",
};

const toneIcon: Record<Tone, LucideIcon> = { neutral: Info, success: CheckCircle2, warning: AlertTriangle, danger: OctagonAlert, info: Info };

/** Status word → tone for dot badges. */
const TONES: Record<string, Tone> = {
  published: "success",
  active: "success",
  confirmed: "success",
  paused: "warning",
  draft: "neutral",
  inactive: "neutral",
  archived: "neutral",
  released: "neutral",
  owner_block: "warning",
  maintenance: "danger",
  preparation: "success",
  reservation: "info",
  pending: "warning",
  in_stay: "info",
  completed: "neutral",
  cancelled: "neutral",
  declined: "neutral",
  no_show: "danger",
  unpaid: "warning",
  partial: "warning",
  paid: "success",
  received: "success",
  void: "neutral",
};

export const sentence = (s: string | null | undefined) => (s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ") : "—");
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function PageHeader({ title, description, actions, badges, back, meta }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; badges?: ReactNode; back?: { href: string; label: string }; meta?: ReactNode }) {
  return (
    <header className="px-4 pt-5 pb-5 md:px-6 md:pt-6">
      {back && (
        <Link href={back.href} className="mb-3 inline-flex items-center gap-1.5 rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none max-md:mb-1 max-md:min-h-11">
          <ArrowLeft className="size-4" />
          {back.label}
        </Link>
      )}
      <div className="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="min-w-0 text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">{title}</h1>
            {badges && <div className="flex flex-wrap items-center gap-1.5">{badges}</div>}
          </div>
          {description && <p className="mt-1.5 max-w-3xl text-sm leading-6 text-muted-foreground">{description}</p>}
          {meta && <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">{meta}</div>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}

export function PageBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("min-w-0 space-y-6 px-4 pb-16 md:px-6", className)}>{children}</div>;
}

export function DetailGrid({ main, aside }: { main: ReactNode; aside?: ReactNode }) {
  if (!aside) return <div className="min-w-0 space-y-6">{main}</div>;
  return (
    <div className="grid min-w-0 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0 space-y-6">{main}</div>
      <aside className="min-w-0 space-y-6">{aside}</aside>
    </div>
  );
}

export function TwoColumn({ children }: { children: ReactNode }) {
  return <div className="grid min-w-0 items-start gap-6 lg:grid-cols-2">{children}</div>;
}

export type StatTile = { label: string; value: ReactNode; hint?: ReactNode; tone?: Tone; icon?: LucideIcon; href?: string; active?: boolean };
const tileCols: Record<number, string> = { 2: "lg:grid-cols-2", 3: "lg:grid-cols-3", 4: "lg:grid-cols-4", 5: "lg:grid-cols-5" };

export function StatTiles({ items, label = "Summary" }: { items: StatTile[]; label?: string }) {
  return (
    <section aria-label={label} className={cn("grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border shadow-xs [&>*:last-child:nth-child(odd)]:col-span-2 lg:[&>*:last-child:nth-child(odd)]:col-span-1", tileCols[items.length] ?? "lg:grid-cols-4")}>
      {items.map((t) => {
        const Icon = t.icon;
        const body = (
          <>
            <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              {Icon && <Icon className="size-3.5" aria-hidden />}
              <span className="truncate">{t.label}</span>
            </span>
            <span className={cn("truncate text-2xl font-semibold tracking-tight tabular-nums", toneText[t.tone ?? "neutral"])}>{t.value}</span>
            {t.hint && <span className="truncate text-xs text-muted-foreground max-md:whitespace-normal">{t.hint}</span>}
          </>
        );
        const base = "relative flex min-w-0 flex-col gap-1 bg-card px-4 py-3.5";
        return t.href ? (
          <Link key={t.label} href={t.href} aria-current={t.active ? "true" : undefined} scroll={false} className={cn(base, "transition-colors hover:bg-muted/50 focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset", t.active && "bg-muted/60 after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-foreground")}>
            {body}
          </Link>
        ) : (
          <div key={t.label} className={base}>
            {body}
          </div>
        );
      })}
    </section>
  );
}

export function Section({ title, description, icon: Icon, action, count, children, footer, flush, className, id }: { title?: ReactNode; description?: ReactNode; icon?: LucideIcon; action?: ReactNode; count?: number; children: ReactNode; footer?: ReactNode; flush?: boolean; className?: string; id?: string }) {
  return (
    <section id={id} className={cn("min-w-0 scroll-mt-20 overflow-hidden rounded-xl border bg-card shadow-xs", className)}>
      {title && (
        <header className="flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b px-4 py-3 max-lg:items-center">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              {Icon && <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
              <span className="min-w-0 truncate">{title}</span>
              {count != null && <span className="rounded-md bg-muted px-1.5 text-xs leading-5 font-medium text-muted-foreground tabular-nums">{count}</span>}
            </h2>
            {description && <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{description}</p>}
          </div>
          {action && <div className="flex shrink-0 flex-wrap items-center gap-2 max-lg:-my-1.5">{action}</div>}
        </header>
      )}
      <div className={flush ? undefined : "p-4"}>{children}</div>
      {footer && <footer className="border-t bg-muted/30 px-4 py-2.5 text-xs leading-5 text-muted-foreground">{footer}</footer>}
    </section>
  );
}

type Item = { label: ReactNode; value: ReactNode; hint?: ReactNode } | false | null | undefined;

export function DescriptionList({ items }: { items: Item[] }) {
  return (
    <dl className="divide-y">
      {items.filter(Boolean).map((it, i) => {
        const r = it as Exclude<Item, false | null | undefined>;
        return (
          <div key={i} className="flex min-w-0 items-baseline justify-between gap-4 px-4 py-2.5 text-sm">
            <dt className="shrink-0 text-muted-foreground">{r.label}</dt>
            <dd className="min-w-0 text-right font-medium [overflow-wrap:anywhere]">
              {r.value}
              {r.hint && <span className="block text-xs font-normal text-muted-foreground">{r.hint}</span>}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export function FactGrid({ items, columns = 3 }: { items: Item[]; columns?: 2 | 3 | 4 }) {
  return (
    <dl className={cn("grid gap-x-6 gap-y-4 sm:grid-cols-2", columns === 3 && "lg:grid-cols-3", columns === 4 && "lg:grid-cols-4")}>
      {items.filter(Boolean).map((it, i) => {
        const r = it as Exclude<Item, false | null | undefined>;
        return (
          <div key={i} className="min-w-0">
            <dt className="text-xs text-muted-foreground">{r.label}</dt>
            <dd className="mt-1 text-sm font-medium [overflow-wrap:anywhere]">{r.value}</dd>
            {r.hint && <dd className="mt-0.5 text-xs text-muted-foreground">{r.hint}</dd>}
          </div>
        );
      })}
    </dl>
  );
}

export function Dot({ tone = "neutral", className }: { tone?: Tone; className?: string }) {
  return <span aria-hidden className={cn("inline-block size-1.5 shrink-0 rounded-full ring-[3px]", toneDot[tone], className)} />;
}

export function StatusBadge({ status, label, tone, className }: { status?: string | null; label?: ReactNode; tone?: Tone; className?: string }) {
  return (
    <span className={cn("inline-flex h-6 max-w-full shrink-0 items-center gap-1.5 text-xs font-medium whitespace-nowrap text-foreground/80", className)}>
      <Dot tone={tone ?? TONES[status ?? ""] ?? "neutral"} />
      <span className="truncate">{label ?? sentence(status)}</span>
    </span>
  );
}

export function Pill({ children, tone, className }: { children: ReactNode; tone?: Tone; className?: string }) {
  return <span className={cn("inline-flex h-6 max-w-full items-center gap-1 rounded-md border px-2 text-xs whitespace-nowrap", tone && tone !== "neutral" ? toneSurface[tone] : "border-transparent bg-transparent px-0 font-medium text-muted-foreground", className)}>{children}</span>;
}

export function Callout({ tone = "neutral", title, children, action, live, icon, className }: { tone?: Tone; title: ReactNode; children?: ReactNode; action?: ReactNode; live?: boolean; icon?: LucideIcon; className?: string }) {
  const Icon = icon ?? toneIcon[tone];
  return (
    <div role={live ? (tone === "danger" || tone === "warning" ? "alert" : "status") : undefined} className={cn("flex min-w-0 gap-3 rounded-xl border px-4 py-3 text-sm", toneSurface[tone], className)}>
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0 opacity-80" />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{title}</p>
        {children && <div className="mt-0.5 leading-6 opacity-90">{children}</div>}
      </div>
      {action && <div className="shrink-0 self-center">{action}</div>}
    </div>
  );
}

export function EmptyState({ icon: Icon = Info, title, description, action, compact }: { icon?: LucideIcon; title: string; description?: ReactNode; action?: ReactNode; compact?: boolean }) {
  return (
    <div className={cn("flex flex-col items-center px-6 text-center", compact ? "py-8" : "py-14")}>
      <span className="grid size-11 place-items-center rounded-xl border bg-background shadow-sm">
        <Icon aria-hidden className="size-5 text-muted-foreground" />
      </span>
      <h3 className="mt-4 text-sm font-semibold">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-sm leading-6 text-muted-foreground">{description}</p>}
      {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

export function EmptyRow({ children }: { children: ReactNode }) {
  return <p className="px-4 py-6 text-center text-sm text-muted-foreground">{children}</p>;
}

export type AttentionItem = { id: string; title: ReactNode; detail?: ReactNode; href?: string; actionLabel?: string; tone?: Tone };

export function AttentionList({ items, empty = "Nothing needs attention." }: { items: AttentionItem[]; empty?: string }) {
  if (!items.length)
    return (
      <p className="flex items-center gap-2 px-4 py-4 text-sm text-muted-foreground">
        <CheckCircle2 className="size-4 text-emerald-600" aria-hidden />
        {empty}
      </p>
    );
  return (
    <ul className="divide-y">
      {items.map((it) => (
        <li key={it.id} className="flex min-w-0 items-start gap-3 px-4 py-3">
          <Dot tone={it.tone ?? "warning"} className="mt-[7px]" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium [overflow-wrap:anywhere]">{it.title}</p>
            {it.detail && <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{it.detail}</p>}
          </div>
          {it.href && (
            <Link href={it.href} className="inline-flex shrink-0 items-center gap-1 rounded-sm text-xs font-medium underline-offset-4 hover:underline max-md:min-h-11">
              {it.actionLabel ?? "Open"}
              <ArrowRight className="size-3" aria-hidden />
            </Link>
          )}
        </li>
      ))}
    </ul>
  );
}

export function ReadinessSegments({ checks, showMissing }: { checks: { id: string; label: string; ready: boolean }[]; showMissing?: boolean }) {
  const ready = checks.filter((c) => c.ready).length;
  const done = ready === checks.length;
  const missing = checks.filter((c) => !c.ready);
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-2">
        <span role="img" aria-label={`${ready} of ${checks.length} readiness checks complete`} className="flex gap-0.5">
          {checks.map((c) => (
            <span key={c.id} title={`${c.label}: ${c.ready ? "done" : "missing"}`} className={cn("h-1.5 w-3.5 rounded-full", c.ready ? (done ? "bg-emerald-500" : "bg-foreground/60") : "bg-muted-foreground/20")} />
          ))}
        </span>
        <span className={cn("text-xs font-medium tabular-nums", done ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground")}>{done ? "Ready" : `${ready}/${checks.length}`}</span>
      </div>
      {showMissing && missing.length > 0 && (
        <p className="mt-1 max-w-64 truncate text-xs text-amber-700 dark:text-amber-400" title={missing.map((c) => c.label).join(", ")}>
          Needs {missing.map((c) => c.label.toLowerCase()).join(", ")}
        </p>
      )}
    </div>
  );
}

export function LinkRows({ items, empty }: { items: { id: string; href?: string; title: ReactNode; meta?: ReactNode; trailing?: ReactNode; leading?: ReactNode }[]; empty?: string }) {
  if (!items.length) return <EmptyRow>{empty ?? "Nothing here yet."}</EmptyRow>;
  return (
    <ul className="divide-y">
      {items.map((it) => {
        const content = (
          <>
            {it.leading && <span className="shrink-0">{it.leading}</span>}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{it.title}</span>
              {it.meta && <span className="mt-0.5 block truncate text-xs text-muted-foreground max-md:whitespace-normal">{it.meta}</span>}
            </span>
            {it.trailing ? <span className="shrink-0">{it.trailing}</span> : it.href ? <ArrowRight className="size-4 shrink-0 text-muted-foreground/60" aria-hidden /> : null}
          </>
        );
        const cls = "group flex min-w-0 items-center gap-3 px-4 py-3";
        return (
          <li key={it.id}>
            {it.href ? (
              <Link href={it.href} className={cn(cls, "transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset")}>
                {content}
              </Link>
            ) : (
              <div className={cls}>{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function RowLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <Link href={href} className={cn("font-medium text-foreground after:absolute after:inset-0 hover:underline hover:underline-offset-4 focus-visible:outline-none focus-visible:after:rounded-sm focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset", className)}>
      {children}
    </Link>
  );
}

export function Muted({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("text-muted-foreground", className)}>{children}</span>;
}

/** Second line under a primary cell; `mobileOnly` repeats a column that is hidden at that width. */
export function SubLine({ children, mobileOnly, className }: { children: ReactNode; mobileOnly?: "sm" | "md" | "lg" | "xl"; className?: string }) {
  return <span className={cn("mt-0.5 block truncate text-xs text-muted-foreground", mobileOnly === "sm" && "@2xl:hidden", mobileOnly === "md" && "@[52rem]:hidden", mobileOnly === "lg" && "@5xl:hidden", mobileOnly === "xl" && "@7xl:hidden", className)}>{children}</span>;
}
