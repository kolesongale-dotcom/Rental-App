import { House } from "lucide-react";

/** Neutral product mark: "Rentals" (DECISIONS D-021). */
export function AppLogo({ showName = true }: { showName?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-2 truncate text-sm font-semibold">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-foreground text-background" aria-hidden>
        <House className="size-3.5" />
      </span>
      {showName && <span className="truncate">Rentals</span>}
    </span>
  );
}
