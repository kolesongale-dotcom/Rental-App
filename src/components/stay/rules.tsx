import { Check } from "lucide-react";

/** House rules as a list (stored one rule per array item). */
export function RulesList({ rules, className }: { rules: string[]; className?: string }) {
  return (
    <ul className={`grid gap-1.5 text-[var(--stay-ink-2)] ${className ?? ""}`}>
      {rules.map((r) => (
        <li key={r} className="flex items-start gap-2"><Check className="mt-1 size-3.5 shrink-0 text-[var(--stay-muted)]" aria-hidden />{r}</li>
      ))}
    </ul>
  );
}
