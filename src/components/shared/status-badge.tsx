import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

// Adapted from OpenKOS (Apache-2.0): status → surface color map. Extended per module as screens land.
type Config = { label: string; variant?: "secondary" | "outline" | "destructive"; tone?: Tone };
type Tone = "green" | "blue" | "amber" | "red" | "purple";

const TONE: Record<Tone, string> = {
  green: "bg-surface-green/70 text-surface-green-foreground border-surface-green-border/80",
  blue: "bg-surface-blue/70 text-surface-blue-foreground border-surface-blue-border/80",
  amber: "bg-surface-amber/70 text-surface-amber-foreground border-surface-amber-border/80",
  red: "bg-surface-red/70 text-surface-red-foreground border-surface-red-border/80",
  purple: "bg-surface-purple/70 text-surface-purple-foreground border-surface-purple-border/80",
};

const CONFIGS: Record<string, Record<string, Config>> = {
  user: {
    active: { label: "Active", tone: "green" },
    invited: { label: "Invite pending", variant: "outline" },
    disabled: { label: "Disabled", variant: "secondary" },
  },
  role: {
    active: { label: "Active", tone: "green" },
    disabled: { label: "Disabled", variant: "secondary" },
  },
  unit: {
    available: { label: "Available", tone: "green" },
    occupied: { label: "Occupied", tone: "blue" },
    maintenance: { label: "Maintenance", tone: "amber" },
    unavailable: { label: "Unavailable", variant: "secondary" },
    archived: { label: "Archived", variant: "secondary" },
  },
};

export function StatusBadge({ domain, value, className }: { domain: keyof typeof CONFIGS; value: string; className?: string }) {
  const config = CONFIGS[domain]?.[value] ?? { label: value, variant: "outline" as const };
  return (
    <Badge variant={config.tone ? "outline" : config.variant} className={cn(config.tone && TONE[config.tone], className)}>
      {config.label}
    </Badge>
  );
}
