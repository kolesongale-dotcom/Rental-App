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
  property: {
    active: { label: "Active", tone: "green" },
    archived: { label: "Archived", variant: "secondary" },
  },
  tenant: {
    active: { label: "Active", tone: "green" },
    inactive: { label: "Inactive", variant: "secondary" },
    archived: { label: "Archived", variant: "secondary" },
  },
  lease: {
    active: { label: "Active", tone: "green" },
    expired: { label: "Expired", variant: "secondary" },
    terminated: { label: "Terminated", variant: "secondary" },
    renewed: { label: "Renewed", tone: "blue" },
  },
  rent: {
    paid: { label: "Paid", tone: "green" },
    partial: { label: "Partial", tone: "blue" },
    overdue: { label: "Overdue", tone: "red" },
    due: { label: "Due", tone: "amber" },
    due_today: { label: "Due Today", tone: "amber" },
    due_soon: { label: "Due Soon", tone: "blue" },
  },
  invoice: {
    pending: { label: "Pending", tone: "amber" },
    due: { label: "Due", tone: "amber" },
    partial: { label: "Partial", tone: "blue" },
    overdue: { label: "Overdue", tone: "red" },
    paid: { label: "Paid", tone: "green" },
    upcoming: { label: "Upcoming", variant: "outline" },
    void: { label: "Void", variant: "secondary" },
  },
  payment: {
    confirmed: { label: "Received", tone: "green" },
    pending: { label: "Awaiting review", tone: "amber" },
    rejected: { label: "Rejected", tone: "red" },
    void: { label: "Void", variant: "secondary" },
  },
  reminder: {
    upcoming: { label: "Before due", variant: "outline" },
    due_today: { label: "Due today", tone: "blue" },
    overdue: { label: "Overdue", tone: "red" },
    manual: { label: "Sent by staff", variant: "secondary" },
  },
  ticket: {
    reported: { label: "Reported", tone: "amber" },
    in_progress: { label: "In progress", tone: "blue" },
    resolved: { label: "Resolved", tone: "green" },
    cancelled: { label: "Cancelled", variant: "secondary" },
  },
  priority: {
    low: { label: "Low", variant: "outline" },
    medium: { label: "Medium", variant: "secondary" },
    high: { label: "High", tone: "amber" },
    urgent: { label: "Urgent", tone: "red" },
  },
  expense: {
    active: { label: "Recorded", tone: "green" },
    voided: { label: "Voided", variant: "secondary" },
  },
  recurring: {
    active: { label: "Active", tone: "green" },
    paused: { label: "Paused", tone: "amber" },
    finished: { label: "Finished", variant: "secondary" },
  },
  settlement: {
    draft: { label: "Draft", tone: "amber" },
    settled: { label: "Settled", tone: "green" },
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
