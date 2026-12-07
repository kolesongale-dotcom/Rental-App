import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { Heading } from "./heading";

// Adapted from OpenKOS (Apache-2.0): workspace page frame with back link, title and actions.
export function EntityWorkspaceLayout({
  title,
  subtitle,
  backHref,
  backLabel,
  actions,
  badges,
  children,
}: {
  title: string;
  subtitle?: string;
  backHref: string;
  backLabel: string;
  actions?: ReactNode;
  badges?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="workspace-enter flex h-full flex-1 flex-col gap-6 overflow-auto rounded-xl p-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <Link href={backHref} className="mb-2 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ChevronLeft className="size-3" aria-hidden />
            {backLabel}
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <Heading title={title} description={subtitle} />
            {badges}
          </div>
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
      <div className="flex-1">{children}</div>
    </div>
  );
}

export function WorkspaceTabs({ tabs, active }: { tabs: { key: string; label: string; href: string }[]; active: string }) {
  return (
    <div className="mb-6 overflow-x-auto overflow-y-hidden border-b">
      <nav className="-mb-px flex min-w-max gap-6" aria-label="Sections">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={t.href}
            aria-current={t.key === active ? "page" : undefined}
            className={`shrink-0 border-b-2 pb-3 text-sm font-medium transition-colors ${
              t.key === active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
