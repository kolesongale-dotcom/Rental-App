/**
 * Date-range prices (D-085 step 2), pure. Staff set a total for a check-in → check-out range
 * ("Jun 12 → Jun 19 · $2,750"); the unit's nightly and monthly prices cover dates without one.
 * Dates are YYYY-MM-DD, check-out exclusive, money in integer cents.
 */
import { addDays, type ISODate } from "@/lib/dates";
import { nightsBetween, stayNights } from "./pricing";

export type PriceRange = { startDate: ISODate; endDate: ISODate; totalCents: number };
export type PricedNight = { date: ISODate; cents: number; source: string };
export const MONTH_NIGHTS = 28;

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** 0 = Sunday … 6 = Saturday. */
export function weekdayOf(d: ISODate) {
  return new Date(`${d}T12:00:00Z`).getUTCDay();
}

/**
 * Split a range's total over its nights: equal shares, the cents left over on the last night,
 * so the nights of a whole range always add up to its total.
 */
export function rangeNights(r: PriceRange): PricedNight[] {
  const dates = stayNights(r.startDate, r.endDate);
  const share = Math.floor(r.totalCents / dates.length);
  return dates.map((date, i) => ({ date, cents: i === dates.length - 1 ? r.totalCents - share * (dates.length - 1) : share, source: "Set price" }));
}

/**
 * Price each night of a stay:
 *  - nights inside a set range take that range's share (a stay that uses whole ranges costs
 *    exactly their totals; part of a range is pro-rated and marked approximate);
 *  - other nights cost the monthly price ÷ 30 on stays of 28+ nights (if set), else the nightly price;
 *  - if any night has no price at all, the price is "to be confirmed" (null).
 */
export function priceNights(a: { checkIn: ISODate; checkOut: ISODate; ranges: PriceRange[]; nightlyCents: number; monthlyCents?: number | null }): { nights: PricedNight[]; approx: boolean } | null {
  const dates = stayNights(a.checkIn, a.checkOut);
  const long = dates.length >= MONTH_NIGHTS && (a.monthlyCents ?? 0) > 0;
  const covering = a.ranges.filter((r) => r.startDate < a.checkOut && a.checkIn < r.endDate);
  const byDate = new Map<ISODate, PricedNight>();
  let approx = false;
  for (const r of covering) {
    if (r.startDate < a.checkIn || r.endDate > a.checkOut) approx = true;
    for (const n of rangeNights(r)) if (n.date >= a.checkIn && n.date < a.checkOut) byDate.set(n.date, n);
  }
  const loose = dates.filter((d) => !byDate.has(d));
  if (loose.length) {
    if (long) {
      // Monthly price over 30 nights, cents left over on the last loose night.
      const total = Math.round((a.monthlyCents! * loose.length) / 30);
      const share = Math.floor(total / loose.length);
      loose.forEach((d, i) => byDate.set(d, { date: d, cents: i === loose.length - 1 ? total - share * (loose.length - 1) : share, source: "Monthly price" }));
    } else if (a.nightlyCents > 0) {
      for (const d of loose) byDate.set(d, { date: d, cents: a.nightlyCents, source: "Nightly price" });
    } else return null;
  }
  return { nights: dates.map((d) => byDate.get(d)!), approx };
}

export type ChangeoverRule = { changeoverOn: boolean; checkInWeekday: number | null; checkOutWeekday: number | null; changeoverFrom: string | null; changeoverTo: string | null };

/** Is the date's month-day inside "MM-DD" → "MM-DD" (inclusive, may wrap past New Year)? Both null = all year. */
export function inYearWindow(d: ISODate, from: string | null, to: string | null) {
  if (!from || !to) return true;
  const md = d.slice(5);
  return from <= to ? md >= from && md <= to : md >= from || md <= to;
}

/** Does the changeover rule apply to a stay starting on this date? */
export function changeoverApplies(rule: ChangeoverRule, checkIn: ISODate) {
  return rule.changeoverOn && rule.checkInWeekday != null && rule.checkOutWeekday != null && inYearWindow(checkIn, rule.changeoverFrom, rule.changeoverTo);
}

/** A guest-friendly reason the dates break the rule, or null. */
export function changeoverProblem(rule: ChangeoverRule, checkIn: ISODate, checkOut: ISODate): string | null {
  if (!changeoverApplies(rule, checkIn)) return null;
  const inDay = WEEKDAYS[rule.checkInWeekday!];
  const outDay = WEEKDAYS[rule.checkOutWeekday!];
  if (weekdayOf(checkIn) !== rule.checkInWeekday || weekdayOf(checkOut) !== rule.checkOutWeekday) return `For these dates, stays run ${inDay} to ${outDay}.`;
  return null;
}

/** "Saturday to Saturday, Jun 1 – Sep 7" style text for staff and guests. */
export function changeoverText(rule: ChangeoverRule) {
  if (!rule.changeoverOn || rule.checkInWeekday == null || rule.checkOutWeekday == null) return null;
  const days = `${WEEKDAYS[rule.checkInWeekday]} to ${WEEKDAYS[rule.checkOutWeekday]}`;
  if (!rule.changeoverFrom || !rule.changeoverTo) return `${days}, all year`;
  const md = (s: string) => new Date(`2001-${s}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return `${days}, ${md(rule.changeoverFrom)} – ${md(rule.changeoverTo)}`;
}

/**
 * Ranges for "fill weeks": every check-in on `inDay` from `from`, checking out on the next
 * `outDay` (a week later when they're the same day), while the check-out is on or before `until`.
 */
export function fillRanges(a: { from: ISODate; until: ISODate; inDay: number; outDay: number }): { startDate: ISODate; endDate: ISODate }[] {
  const out: { startDate: ISODate; endDate: ISODate }[] = [];
  let d = a.from;
  while (weekdayOf(d) !== a.inDay) d = addDays(d, 1);
  const len = ((a.outDay - a.inDay + 7) % 7) || 7;
  for (; ; d = addDays(d, 7)) {
    const end = addDays(d, len);
    if (end > a.until) break;
    out.push({ startDate: d, endDate: end });
    if (out.length >= 200) break;
  }
  return out;
}

/** Lowest price per night among future set ranges and the nightly price, for "from $X / night". */
export function fromPerNight(ranges: PriceRange[], nightlyCents: number, today: ISODate) {
  const per = ranges.filter((r) => r.endDate > today).map((r) => Math.round(r.totalCents / nightsBetween(r.startDate, r.endDate)));
  if (nightlyCents > 0) per.push(nightlyCents);
  return per.length ? Math.min(...per) : null;
}
