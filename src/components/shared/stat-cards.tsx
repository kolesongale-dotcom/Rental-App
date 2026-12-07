import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export type Stat = { label: string; value: ReactNode; hint?: ReactNode; icon?: LucideIcon; tone?: "default" | "danger" | "warning" };

// Adapted from OpenKOS (Apache-2.0): metric cards above list pages.
export function StatCards({ stats }: { stats: Stat[] }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {stats.map((s) => (
        <div key={s.label} className="rounded-xl border bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-muted-foreground">{s.label}</p>
            {s.icon && <s.icon className="size-4 text-muted-foreground" aria-hidden />}
          </div>
          <p
            className={`mt-2 text-2xl font-semibold tracking-tight tabular-nums ${
              s.tone === "danger" ? "text-red-600 dark:text-red-400" : s.tone === "warning" ? "text-amber-600 dark:text-amber-400" : ""
            }`}
          >
            {s.value}
          </p>
          {s.hint && <p className="mt-1 text-xs text-muted-foreground">{s.hint}</p>}
        </div>
      ))}
    </div>
  );
}
