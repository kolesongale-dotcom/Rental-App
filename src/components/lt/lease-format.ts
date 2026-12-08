import type { FilterMeta } from "@/components/data-table/filter-bar";
import { formatISODate, ordinal } from "@/lib/dates";
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS } from "@/lib/payments/allocate";

/** Display helpers shared by server pages and client tables. */
export const dueDayText = (l: { dueDay: number; billingInterval: string }) =>
  l.billingInterval === "week" ? "Weekly" : l.dueDay === 31 ? "Last day" : ordinal(l.dueDay);

export const UNIT_KIND_LABEL = { long_term: "Long-term", short_term: "Short-term", both: "Both" } as const;
/** Leased to tenants (long-term or both). */
export const takesLeases = (kind: string) => kind !== "short_term";
/** Booked by guests (short-term or both). */
export const takesStays = (kind: string) => kind !== "long_term";

type Term = { startDate: string; endDate: string | null; continuesMonthToMonth?: boolean };

/**
 * When a lease ends (D-080): a fixed date; a date "then month-to-month" when it rolls over; or
 * just "Month-to-month" for an older lease saved without an end date.
 */
export const endText = (l: Omit<Term, "startDate">) =>
  !l.endDate ? "Month-to-month" : l.continuesMonthToMonth ? `${formatISODate(l.endDate)}, then month-to-month` : formatISODate(l.endDate);

/** "06/01/2025 – 05/31/2026", "… – 05/31/2026, then month-to-month", or "06/01/2025 – Month-to-month". */
export const termText = (l: Term) => `${formatISODate(l.startDate)} – ${endText(l)}`;

export const LEASE_STATUS_FILTER: FilterMeta = {
  key: "status",
  label: "Statuses",
  options: [
    { value: "active", label: "Active" },
    { value: "expired", label: "Expired" },
    { value: "renewed", label: "Renewed" },
    { value: "terminated", label: "Terminated" },
  ],
};
export const PAYMENT_STATUS_FILTER: FilterMeta = {
  key: "payment_status",
  label: "Payment",
  options: [
    { value: "overdue", label: "Overdue" },
    { value: "due_today", label: "Due Today" },
    { value: "due_soon", label: "Due Soon" },
    { value: "due", label: "Due" },
    { value: "partial", label: "Partial" },
    { value: "paid", label: "Paid" },
  ],
};

export const INVOICE_STATUS_FILTER: FilterMeta = {
  key: "status",
  label: "Statuses",
  options: [
    { value: "overdue", label: "Overdue" },
    { value: "pending", label: "Pending" },
    { value: "partial", label: "Partial" },
    { value: "upcoming", label: "Upcoming" },
    { value: "paid", label: "Paid" },
    { value: "void", label: "Void" },
  ],
};

export const PROPERTY_TYPE_LABELS: Record<string, string> = {
  single_family: "Single-family home",
  duplex: "Duplex",
  multifamily: "Multifamily",
  condo: "Condo",
  townhouse: "Townhouse",
  other: "Other",
};

export const UNIT_STATUS_FILTER: FilterMeta = {
  key: "status",
  label: "Statuses",
  options: [
    { value: "available", label: "Available" },
    { value: "occupied", label: "Occupied" },
    { value: "maintenance", label: "Maintenance" },
    { value: "unavailable", label: "Unavailable" },
    { value: "archived", label: "Archived" },
  ],
};

/** "2 bd · 1.5 ba · 850 sq ft" */
export const unitSize = (u: { bedrooms: number | null; bathroomsHalfUnits: number | null; squareFeet: number | null }) =>
  [
    u.bedrooms != null && (u.bedrooms === 0 ? "Studio" : `${u.bedrooms} bd`),
    u.bathroomsHalfUnits != null && `${u.bathroomsHalfUnits / 2} ba`,
    u.squareFeet != null && `${u.squareFeet.toLocaleString("en-US")} sq ft`,
  ]
    .filter(Boolean)
    .join(" · ") || "—";

export const PAYMENT_RECORD_STATUS_FILTER: FilterMeta = {
  key: "status",
  label: "Statuses",
  options: [
    { value: "confirmed", label: "Received" },
    { value: "pending", label: "Awaiting review" },
    { value: "rejected", label: "Rejected" },
    { value: "void", label: "Void" },
  ],
};

export const PAYMENT_METHOD_FILTER: FilterMeta = {
  key: "method",
  label: "Methods",
  options: PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] })),
};

/** "Check #1042", "Zelle", ... */
export const methodText = (p: { method: string; checkNumber?: string | null }) =>
  p.method === "check" && p.checkNumber ? `Check #${p.checkNumber}` : (PAYMENT_METHOD_LABELS[p.method as keyof typeof PAYMENT_METHOD_LABELS] ?? p.method);

export const TICKET_STATUS_FILTER: FilterMeta = {
  key: "status",
  label: "Statuses",
  options: [
    { value: "reported", label: "Reported" },
    { value: "in_progress", label: "In progress" },
    { value: "resolved", label: "Resolved" },
    { value: "cancelled", label: "Cancelled" },
  ],
};

export const TICKET_PRIORITY_FILTER: FilterMeta = {
  key: "priority",
  label: "Priorities",
  options: [
    { value: "urgent", label: "Urgent" },
    { value: "high", label: "High" },
    { value: "medium", label: "Medium" },
    { value: "low", label: "Low" },
  ],
};

export const TICKET_ASSIGNED_FILTER: FilterMeta = {
  key: "assigned",
  label: "Assigned",
  options: [
    { value: "me", label: "Assigned to me" },
    { value: "none", label: "Unassigned" },
  ],
};

export const EXPENSE_STATUS_FILTER: FilterMeta = {
  key: "status",
  label: "Status",
  options: [
    { value: "active", label: "Recorded" },
    { value: "voided", label: "Voided" },
  ],
};

export const RECURRING_STATE_FILTER: FilterMeta = {
  key: "state",
  label: "Status",
  options: [
    { value: "active", label: "Active" },
    { value: "paused", label: "Paused" },
    { value: "finished", label: "Finished" },
  ],
};
