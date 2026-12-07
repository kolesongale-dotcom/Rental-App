/**
 * Rent schedule: the billing periods of a lease (pure; unit tested).
 * Adapted from OpenKOS (Apache-2.0) Lease::schedule(), with two changes
 * recorded in DECISIONS D-036:
 *  - a lease that starts mid-month gets a prorated first period (U.S. practice)
 *    instead of OpenKOS's free stub; `prorate: false` keeps OpenKOS behavior;
 *  - weekly leases step by weeks (OpenKOS stepped weekly leases by months).
 */
import {
  addDays,
  addMonths,
  dayOf,
  daysBetweenInclusive,
  formatMonthYear,
  formatRange,
  minDate,
  startOfMonth,
  withDay,
  type ISODate,
} from "@/lib/dates";
import { roundCents } from "@/lib/money";

export type BillingInterval = "month" | "week" | "year";
export type BillingStrategy = "advance" | "arrears";

export type LeaseTerms = {
  startDate: ISODate;
  endDate: ISODate | null;
  rentCents: number;
  interval: BillingInterval;
  count: number;
  strategy: BillingStrategy;
  dueDay: number;
  prorate: boolean;
};

export type RentPeriod = {
  periodStart: ISODate;
  periodEnd: ISODate;
  dueDate: ISODate;
  amountCents: number;
  prorated: boolean;
  description: string;
};

const MAX_PERIODS = 2000;

/** Every period whose start is on or before `through`. */
export function rentSchedule(terms: LeaseTerms, through: ISODate): RentPeriod[] {
  if (terms.rentCents <= 0 || terms.count < 1) return [];
  return terms.interval === "week" ? weekly(terms, through) : monthly(terms, through);
}

function monthly(t: LeaseTerms, through: ISODate): RentPeriod[] {
  const span = t.interval === "year" ? 12 * t.count : t.count;
  const out: RentPeriod[] = [];
  const startsOnFirst = dayOf(t.startDate) === 1;
  let anchor: ISODate;

  if (startsOnFirst) {
    anchor = t.startDate;
  } else if (t.prorate) {
    anchor = addMonths(startOfMonth(t.startDate), 1);
    const fullStart = startOfMonth(t.startDate);
    const fullEnd = addDays(addMonths(fullStart, span), -1);
    const stubEnd = t.endDate ? minDate(addDays(anchor, -1), t.endDate) : addDays(anchor, -1);
    if (t.startDate <= through) {
      const amount = prorated(t.rentCents, daysBetweenInclusive(t.startDate, stubEnd), daysBetweenInclusive(fullStart, fullEnd));
      out.push({
        periodStart: t.startDate,
        periodEnd: stubEnd,
        dueDate: t.strategy === "advance" ? t.startDate : withDay(anchor, t.dueDay),
        amountCents: amount,
        prorated: true,
        description: `Rent – ${formatRange(t.startDate, stubEnd)} (prorated)`,
      });
    }
  } else {
    // OpenKOS: if the lease starts after the due day, billing begins next month.
    anchor = dayOf(t.startDate) > t.dueDay ? addMonths(startOfMonth(t.startDate), 1) : startOfMonth(t.startDate);
  }

  for (let k = 0; out.length < MAX_PERIODS; k++) {
    const ps = addMonths(anchor, k * span);
    if (ps > through) break;
    if (t.endDate && ps > t.endDate) break;
    const fullEnd = addDays(addMonths(ps, span), -1);
    const pe = t.endDate ? minDate(fullEnd, t.endDate) : fullEnd;
    const clipped = pe !== fullEnd;
    let due = withDay(ps, t.dueDay);
    if (t.endDate && due > t.endDate) due = t.endDate;
    if (t.strategy === "arrears") due = withDay(addMonths(due, span), t.dueDay);
    const isProrated = clipped && t.prorate;
    out.push({
      periodStart: ps,
      periodEnd: pe,
      dueDate: due,
      amountCents: isProrated
        ? prorated(t.rentCents, daysBetweenInclusive(ps, pe), daysBetweenInclusive(ps, fullEnd))
        : t.rentCents,
      prorated: isProrated,
      description:
        span === 1 && !clipped
          ? `Rent – ${formatMonthYear(ps)}`
          : `Rent – ${formatRange(ps, pe)}${isProrated ? " (prorated)" : ""}`,
    });
  }
  return out;
}

function weekly(t: LeaseTerms, through: ISODate): RentPeriod[] {
  const days = 7 * t.count;
  const out: RentPeriod[] = [];
  for (let k = 0; out.length < MAX_PERIODS; k++) {
    const ps = addDays(t.startDate, k * days);
    if (ps > through) break;
    if (t.endDate && ps > t.endDate) break;
    const fullEnd = addDays(ps, days - 1);
    const pe = t.endDate ? minDate(fullEnd, t.endDate) : fullEnd;
    const isProrated = pe !== fullEnd && t.prorate;
    out.push({
      periodStart: ps,
      periodEnd: pe,
      dueDate: t.strategy === "advance" ? ps : addDays(pe, 1),
      amountCents: isProrated ? prorated(t.rentCents, daysBetweenInclusive(ps, pe), days) : t.rentCents,
      prorated: isProrated,
      description: `Rent – ${formatRange(ps, pe)}${isProrated ? " (prorated)" : ""}`,
    });
  }
  return out;
}

function prorated(rent: number, covered: number, full: number) {
  return roundCents((rent * covered) / full);
}

/** Rent expressed per month (OpenKOS "Monthly equivalent"). */
export function monthlyEquivalentCents(rentCents: number, interval: BillingInterval, count: number) {
  if (interval === "week") return roundCents((rentCents * 52) / 12 / count);
  if (interval === "year") return roundCents(rentCents / 12 / count);
  return roundCents(rentCents / count);
}

/** "/month", "/ 3 months", "/week", "/ 2 weeks", "/year". */
export function billingLabel(interval: BillingInterval, count: number) {
  if (count === 1) return `/${interval}`;
  return `/ ${count} ${interval}s`;
}

export const BILLING_STRATEGIES: { value: BillingStrategy; label: string; description: string }[] = [
  { value: "advance", label: "Advance (due within period)", description: "Rent is due at the start of each period." },
  { value: "arrears", label: "Arrears (due after period)", description: "Rent is due after the period has been lived in." },
];
