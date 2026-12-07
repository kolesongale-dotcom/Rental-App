/**
 * Recurring expense dates (adapted from OpenKOS RecurringExpense, Apache-2.0).
 * Occurrence k is counted from the start date, not from the previous one, so
 * a bill on the 31st lands on Feb 28 and is back on Mar 31 (no drift).
 */
import { addDays, addMonths, type ISODate } from "@/lib/dates";

export const RECURRENCE_UNITS = ["week", "month", "year"] as const;
export type RecurrenceUnit = (typeof RECURRENCE_UNITS)[number];

export type Schedule = { startDate: ISODate; endDate: ISODate | null; everyCount: number; everyUnit: RecurrenceUnit };

export function occurrenceAt(s: Schedule, k: number): ISODate {
  if (s.everyUnit === "week") return addDays(s.startDate, 7 * s.everyCount * k);
  return addMonths(s.startDate, (s.everyUnit === "year" ? 12 : 1) * s.everyCount * k);
}

/** At most this many dates are recorded per run, so a bad start date can't flood the books. */
export const MAX_CATCH_UP = 120;

/**
 * Dates due from occurrence `fromIndex` up to `today` (and the end date),
 * plus the index and date of the next one (null when the schedule is over).
 */
export function dueOccurrences(s: Schedule, fromIndex: number, today: ISODate) {
  const dates: ISODate[] = [];
  let k = fromIndex;
  for (;;) {
    const d = occurrenceAt(s, k);
    if (s.endDate && d > s.endDate) return { dates, nextIndex: k, nextDate: null };
    if (d > today || dates.length >= MAX_CATCH_UP) return { dates, nextIndex: k, nextDate: d };
    dates.push(d);
    k++;
  }
}

/** First occurrence on or after `date` (used when a paused schedule resumes: missed dates are skipped). */
export function indexOnOrAfter(s: Schedule, date: ISODate) {
  let k = 0;
  while (occurrenceAt(s, k) < date) k++;
  return k;
}

export function everyText(count: number, unit: RecurrenceUnit) {
  if (count === 1) return { week: "Weekly", month: "Monthly", year: "Yearly" }[unit];
  if (unit === "month" && count === 3) return "Quarterly";
  return `Every ${count} ${unit}s`;
}

/**
 * Default categories, one per IRS Schedule E (Form 1040) expense line, so the
 * totals map straight onto the landlord's tax form.
 */
export const DEFAULT_CATEGORIES: { name: string; line: number | null }[] = [
  { name: "Advertising", line: 5 },
  { name: "Auto and travel", line: 6 },
  { name: "Cleaning and maintenance", line: 7 },
  { name: "Commissions", line: 8 },
  { name: "Insurance", line: 9 },
  { name: "Legal and professional fees", line: 10 },
  { name: "Management fees", line: 11 },
  { name: "Mortgage interest", line: 12 },
  { name: "Other interest", line: 13 },
  { name: "Repairs", line: 14 },
  { name: "Supplies", line: 15 },
  { name: "Taxes", line: 16 },
  { name: "Utilities", line: 17 },
  { name: "Other", line: 19 },
];
