import type { FilterMeta } from "@/components/data-table/filter-bar";
import { formatISODate, ordinal } from "@/lib/dates";

/** Display helpers shared by server pages and client tables. */
export const dueDayText = (l: { dueDay: number; billingInterval: string }) =>
  l.billingInterval === "week" ? "Weekly" : l.dueDay === 31 ? "Last day" : ordinal(l.dueDay);

export const termText = (l: { startDate: string; endDate: string | null }) =>
  `${formatISODate(l.startDate)} – ${l.endDate ? formatISODate(l.endDate) : "Month-to-month"}`;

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
