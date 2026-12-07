/**
 * Payment allocation and reminder timing. Pure functions: shared by the
 * server (authoritative) and the Record Payment sheet (live preview).
 * Adapted from OpenKOS AllocatePayment / PaymentReminderScheduler (Apache-2.0).
 */
import { addDays, type ISODate } from "../dates";

export type OpenInvoice = { id: string; number: string; dueDate: ISODate; balanceCents: number };
export type Allocation = { invoiceId: string; amountCents: number };

/**
 * Split a payment across a lease's open invoices: the chosen invoice first
 * (when the payment was recorded from an invoice), then oldest due date first.
 * Returns null when the amount is more than everything the lease owes.
 */
export function allocatePayment(open: OpenInvoice[], amountCents: number, preferInvoiceId?: string | null): Allocation[] | null {
  if (!Number.isInteger(amountCents) || amountCents <= 0) return null;
  const ordered = [...open]
    .filter((i) => i.balanceCents > 0)
    .sort((a, b) => {
      if (a.id === preferInvoiceId) return -1;
      if (b.id === preferInvoiceId) return 1;
      return a.dueDate.localeCompare(b.dueDate) || a.number.localeCompare(b.number);
    });
  const out: Allocation[] = [];
  let left = amountCents;
  for (const inv of ordered) {
    if (left === 0) break;
    const take = Math.min(left, inv.balanceCents);
    out.push({ invoiceId: inv.id, amountCents: take });
    left -= take;
  }
  return left === 0 ? out : null;
}

export type ReminderSettings = { daysBefore: number; overdueDays: number[] };
export type ReminderKind = { type: "upcoming" | "due_today" | "overdue"; days: number };

/**
 * Which automatic reminder (if any) an open invoice gets today: N days before
 * the due date, on the due date, and on each listed day after it.
 */
export function reminderFor(dueDate: ISODate, today: ISODate, s: ReminderSettings): ReminderKind | null {
  if (dueDate === today) return { type: "due_today", days: 0 };
  if (dueDate > today) {
    return s.daysBefore > 0 && addDays(today, s.daysBefore) === dueDate ? { type: "upcoming", days: s.daysBefore } : null;
  }
  const late = s.overdueDays.find((d) => addDays(dueDate, d) === today);
  return late ? { type: "overdue", days: late } : null;
}

export const PAYMENT_METHODS = ["check", "cash", "ach", "zelle", "venmo", "money_order", "card", "other"] as const;
export type PaymentMethodValue = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_METHOD_LABELS: Record<PaymentMethodValue, string> = {
  check: "Check",
  cash: "Cash",
  ach: "Bank transfer (ACH)",
  zelle: "Zelle",
  venmo: "Venmo",
  money_order: "Money order",
  card: "Card",
  other: "Other",
};
