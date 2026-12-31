"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/*
 * The bottom bar on phones and small tablets (D-089), modelled on the owner's Acres app: one icon
 * per section. Tapping a section never leaves the page. It pops up a card with every page in that
 * section, and the person picks from there. A tab with an `href` is a page of its own and opens at
 * once. While the bar is on screen, --bottombar-h (globals.css) lifts everything pinned to the
 * bottom above it.
 */
export type BarLink = { title: string; href: string; exact?: boolean; count?: number; external?: boolean };
export type BarGroup = { title?: string; items: BarLink[] };
export type BarTab = {
  key: string;
  /** Under the icon: short. */
  label: string;
  /** Full name: the card's title and what a screen reader says. */
  name?: string;
  icon: LucideIcon;
  count?: number;
  /** Marks the tab as the current one; worked out from its links when left out. */
  active?: boolean;
  exact?: boolean;
} & ({ href: string } | { groups: BarGroup[]; footer?: ReactNode });

const isAt = (path: string, href: string, exact?: boolean) => path === href || (!exact && path.startsWith(`${href}/`));

function Count({ n, className }: { n: number; className?: string }) {
  return (
    <span className={cn("min-w-[18px] rounded-full bg-[var(--bar-count)] px-1.5 text-center text-[11px] leading-[18px] font-bold text-white tabular-nums", className)}>
      {n > 99 ? "99+" : n}
      <span className="sr-only"> new</span>
    </span>
  );
}

export function BottomBar({ tabs, label, className }: { tabs: BarTab[]; label: string; className?: string }) {
  const path = usePathname();
  const [open, setOpen] = useState<{ key: string; path: string } | null>(null);
  const [left, setLeft] = useState(8);
  const bar = useRef<HTMLElement>(null);
  // Going to another page closes the card.
  const openKey = open && open.path === path ? open.key : null;

  useEffect(() => {
    if (!openKey) return;
    const close = () => setOpen(null);
    const away = (e: PointerEvent) => {
      if (!bar.current?.contains(e.target as Node)) close();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      bar.current?.querySelector<HTMLButtonElement>(`[data-tab="${openKey}"]`)?.focus();
      close();
    };
    // A phone's own address bar sliding away changes only the height, so only a new width closes it.
    const width = window.innerWidth;
    const turned = () => window.innerWidth !== width && close();
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    window.addEventListener("resize", turned);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
      window.removeEventListener("resize", turned);
    };
  }, [openKey]);

  if (tabs.length === 0) return null;

  function toggle(key: string, button: HTMLElement) {
    if (openKey === key) return setOpen(null);
    // Nearly full width on a phone; on a tablet the card sits over its button.
    const screen = document.documentElement.clientWidth;
    const w = Math.min(screen - 16, 380);
    const r = button.getBoundingClientRect();
    setLeft(Math.max(8, Math.min(r.left + r.width / 2 - w / 2, screen - w - 8)));
    setOpen({ key, path });
  }

  const tabClass = (on: boolean, expanded = false) =>
    cn(
      "flex h-14 w-full flex-col items-center justify-center gap-[3px] rounded-lg text-[clamp(10.5px,2.95vw,12.5px)] font-semibold outline-none select-none [-webkit-tap-highlight-color:transparent] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
      on || expanded ? "text-[var(--bar-on)]" : "text-muted-foreground active:bg-muted",
      expanded && "bg-[var(--bar-on-bg)]",
    );

  return (
    <>
      {openKey && <div className="fixed inset-0 z-30 animate-in bg-black/30 duration-150 fade-in-0 lg:hidden print:hidden" aria-hidden />}
      <nav
        ref={bar}
        aria-label={label}
        data-bottombar=""
        className={cn(
          "bottom-bar fixed inset-x-0 bottom-0 z-40 flex justify-center gap-0.5 border-t bg-card pt-[5px] pr-[max(6px,env(safe-area-inset-right))] pb-[calc(4px+env(safe-area-inset-bottom))] pl-[max(6px,env(safe-area-inset-left))] text-foreground shadow-[0_-4px_18px_rgb(0_0_0/0.07)] lg:hidden print:hidden",
          className,
        )}
      >
        {tabs.map((t) => {
          const Icon = t.icon;
          const face = (
            <>
              <span className="relative grid">
                <Icon className="size-[22px]" aria-hidden />
                {!!t.count && <Count n={t.count} className="absolute -top-1.5 left-3" />}
              </span>
              <span className="max-w-full truncate">{t.label}</span>
            </>
          );
          if ("href" in t) {
            const on = t.active ?? isAt(path, t.href, t.exact);
            return (
              <div key={t.key} className="max-w-36 min-w-0 flex-1">
                <Link href={t.href} aria-current={on ? "page" : undefined} onClick={() => setOpen(null)} className={tabClass(on)}>
                  {face}
                </Link>
              </div>
            );
          }
          const on = t.active ?? t.groups.some((g) => g.items.some((i) => !i.external && isAt(path, i.href, i.exact)));
          const expanded = openKey === t.key;
          const name = t.name ?? t.label;
          return (
            <div key={t.key} className="max-w-36 min-w-0 flex-1">
              <button type="button" data-tab={t.key} aria-haspopup="true" aria-expanded={expanded} data-here={on || undefined} onClick={(e) => toggle(t.key, e.currentTarget)} className={tabClass(on, expanded)}>
                {face}
              </button>
              {expanded && (
                <div
                  role="group"
                  aria-label={name}
                  style={{ "--card-left": `${left}px` } as CSSProperties}
                  className="fixed bottom-[calc(var(--bottombar-h)+8px)] left-(--card-left) max-h-[calc(100dvh-var(--bottombar-h)-4.5rem)] w-[min(380px,calc(100vw-16px))] animate-in overflow-y-auto overscroll-contain rounded-2xl border bg-card p-2 shadow-[0_12px_40px_rgb(0_0_0/0.28)] duration-150 fade-in-0 slide-in-from-bottom-2 motion-reduce:animate-none"
                >
                  <p className="px-3 pt-2 pb-1.5 text-[17px] font-bold">{name}</p>
                  {t.groups.map((g, i) => (
                    <div key={g.title ?? i} className="grid grid-cols-2 gap-x-1 not-first-of-type:mt-1.5 not-first-of-type:border-t not-first-of-type:pt-1.5">
                      {g.title && <p className="col-span-2 px-3 pt-1.5 pb-1 text-xs font-bold tracking-[0.09em] text-muted-foreground uppercase">{g.title}</p>}
                      {g.items.map((item) => {
                        const here = !item.external && isAt(path, item.href, item.exact);
                        const cls = cn(
                          "flex min-h-[46px] min-w-0 items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-[15.5px] leading-tight font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                          here ? "bg-[var(--bar-on-bg)] font-bold text-[var(--bar-on)]" : "active:bg-muted",
                        );
                        const body = (
                          <>
                            <span className="min-w-0 [overflow-wrap:anywhere]">{item.title}</span>
                            {!!item.count && <Count n={item.count} />}
                          </>
                        );
                        return item.external ? (
                          <a key={item.href} href={item.href} className={cls} onClick={() => setOpen(null)}>
                            {body}
                          </a>
                        ) : (
                          <Link key={item.href} href={item.href} aria-current={path === item.href ? "page" : undefined} className={cls} onClick={() => setOpen(null)}>
                            {body}
                          </Link>
                        );
                      })}
                    </div>
                  ))}
                  {t.footer && <div className="mt-1.5 border-t pt-1.5">{t.footer}</div>}
                </div>
              )}
            </div>
          );
        })}
      </nav>
    </>
  );
}
