/**
 * Nightly stay pricing (pure). Behavior adapted from Openfront Rental's stay pricing (MIT),
 * re-implemented: dates are YYYY-MM-DD, check-out exclusive; all money is integer cents and
 * percentages are basis points (100 bps = 1%), rounded half away from zero per amount.
 *
 *  - Each night costs the highest-priority season covering it (fixed price, or the base
 *    changed by ±bps), else the base rate.
 *  - Length-of-stay discount: monthly from 28 nights, otherwise weekly from 7; never both.
 *    It lowers the nights themselves (in proportion, remainder on the last night), so
 *    percentage fees and taxes see the discounted price.
 *  - Minimum stay = the larger of the plan's rule and any night's season rule.
 *  - Fees: only required ones; pet fees only when pets come (per pet when per-guest).
 *  - Taxes apply to lodging plus taxable fees. Inclusive taxes are shown, not added.
 */
import { addDays, isISODate, type ISODate } from "@/lib/dates";

export const MAX_STAY_NIGHTS = 365;
export const WEEKLY_NIGHTS = 7;
export const MONTHLY_NIGHTS = 28;
export const MAX_DISCOUNT_BPS = 9000;
const MAX_TOTAL_CENTS = 2_147_483_647; // money columns are 32-bit

export class PricingError extends Error {}

export type SeasonInput = { name: string; startDate: ISODate; endDate: ISODate; nightlyCents?: number | null; adjustmentBps?: number | null; minStay?: number | null; priority?: number | null };
export type FeeInput = { name: string; feeType: "cleaning" | "pet" | "extra_guest" | "other"; calc: "fixed" | "per_night" | "per_guest" | "percentage"; amountCents: number; percentBps: number; taxable: boolean; required: boolean };
export type TaxInput = { name: string; rateBps: number; inclusive: boolean };

export type QuoteInput = {
  checkIn: ISODate;
  checkOut: ISODate;
  baseNightlyCents: number;
  minStay?: number;
  maxStay?: number | null;
  guests: number;
  pets?: number;
  maxGuests: number;
  securityDepositCents?: number;
  seasons?: SeasonInput[];
  fees?: FeeInput[];
  taxes?: TaxInput[];
  weeklyDiscountBps?: number;
  monthlyDiscountBps?: number;
  /** Nights already priced by date-range prices (D-085); replaces the base rate and seasons. */
  presetNights?: { date: ISODate; cents: number; source: string }[];
  /** No price is set for some of these dates: the nights are $0 and staff confirm the price. */
  priceToConfirm?: boolean;
  /** Part of a set range was used, so the price is pro-rated. */
  approx?: boolean;
};

export type QuoteNight = { date: ISODate; cents: number; listCents: number; source: string };
export type Quote = {
  checkIn: ISODate;
  checkOut: ISODate;
  nights: QuoteNight[];
  nightCount: number;
  minStay: number;
  lodgingCents: number;
  discount: { name: string; bps: number; cents: number } | null;
  fees: { name: string; feeType: FeeInput["feeType"]; cents: number; taxable: boolean }[];
  feeCents: number;
  taxableCents: number;
  taxes: { name: string; rateBps: number; cents: number }[];
  taxCents: number;
  includedTaxes: { name: string; rateBps: number; cents: number }[];
  depositCents: number;
  totalCents: number;
  priceToConfirm: boolean;
  approx: boolean;
};

/** Round half away from zero; amounts here are never negative except season adjustments. */
const bps = (cents: number, points: number) => Math.sign(cents * points) * Math.round(Math.abs(cents * points) / 10_000);

const wholeCents = (n: number, what: string) => {
  if (!Number.isSafeInteger(n) || n < 0) throw new PricingError(`${what} must be zero or more.`);
  return n;
};

function dayNumber(d: ISODate) {
  return Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86_400_000;
}

/** Nights between two dates (check-out exclusive). */
export function nightsBetween(checkIn: ISODate, checkOut: ISODate) {
  if (!isISODate(checkIn) || !isISODate(checkOut)) throw new PricingError("Pick valid dates.");
  return dayNumber(checkOut) - dayNumber(checkIn);
}

/** Every night of a stay, first to last (the check-out date is not a night). */
export function stayNights(checkIn: ISODate, checkOut: ISODate): ISODate[] {
  const n = nightsBetween(checkIn, checkOut);
  if (n <= 0) throw new PricingError("Check-out must be after check-in.");
  if (n > MAX_STAY_NIGHTS) throw new PricingError(`Stays can be at most ${MAX_STAY_NIGHTS} nights.`);
  return Array.from({ length: n }, (_, i) => addDays(checkIn, i));
}

/** Half-open ranges [aStart, aEnd) and [bStart, bEnd) share at least one night. */
export const rangesOverlap = (aStart: ISODate, aEnd: ISODate, bStart: ISODate, bEnd: ISODate) => aStart < bEnd && bStart < aEnd;

export function stayDiscount(nights: number, weeklyBps = 0, monthlyBps = 0) {
  const ok = (v: number) => (Number.isSafeInteger(v) && v > 0 && v <= MAX_DISCOUNT_BPS ? v : 0);
  if (nights >= MONTHLY_NIGHTS && ok(monthlyBps)) return { name: "Monthly stay discount", bps: ok(monthlyBps) };
  if (nights >= WEEKLY_NIGHTS && ok(weeklyBps)) return { name: "Weekly stay discount", bps: ok(weeklyBps) };
  return null;
}

/** The price of one night and the rule that set it. */
export function nightRate(date: ISODate, baseCents: number, seasons: SeasonInput[] = []) {
  const season = seasons
    .filter((s) => s.startDate <= date && date < s.endDate)
    .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || (a.startDate < b.startDate ? 1 : -1))[0];
  if (!season) return { cents: baseCents, source: "Base rate", minStay: 1 };
  const cents = season.nightlyCents ?? baseCents + bps(baseCents, season.adjustmentBps ?? 0);
  return { cents: wholeCents(cents, `${season.name} nightly rate`), source: season.name, minStay: Math.max(1, season.minStay ?? 1) };
}

export function quoteStay(input: QuoteInput): Quote {
  wholeCents(input.baseNightlyCents, "The nightly rate");
  const depositCents = wholeCents(input.securityDepositCents ?? 0, "The security deposit");
  if (!Number.isSafeInteger(input.guests) || input.guests < 1) throw new PricingError("A stay needs at least one guest.");
  if (input.guests > input.maxGuests) throw new PricingError(`This place sleeps up to ${input.maxGuests} guests.`);
  const pets = input.pets ?? 0;
  if (!Number.isSafeInteger(pets) || pets < 0) throw new PricingError("Pets must be a whole number.");

  const dates = stayNights(input.checkIn, input.checkOut);
  if (input.maxStay != null && dates.length > input.maxStay) throw new PricingError(`The longest stay is ${input.maxStay} nights.`);

  const preset = input.presetNights && new Map(input.presetNights.map((n) => [n.date, n]));
  const list = dates.map((date) => {
    const n = preset?.get(date);
    if (preset) return { date, cents: wholeCents(n?.cents ?? 0, "A night's price"), source: n?.source ?? "To be confirmed", minStay: 1 };
    return { date, ...nightRate(date, input.baseNightlyCents, input.seasons) };
  });
  const minStay = Math.max(input.minStay ?? 1, ...list.map((n) => n.minStay));
  if (dates.length < minStay) throw new PricingError(`The shortest stay for these dates is ${minStay} nights.`);

  const listCents = list.reduce((a, n) => a + n.cents, 0);
  const rule = stayDiscount(dates.length, input.weeklyDiscountBps, input.monthlyDiscountBps);
  const discountCents = rule ? bps(listCents, rule.bps) : 0;
  let left = discountCents;
  const nights: QuoteNight[] = list.map((n, i) => {
    const share = !discountCents ? 0 : i === list.length - 1 ? left : Math.min(left, listCents ? Math.floor((n.cents * discountCents) / listCents) : 0);
    left -= share;
    return { date: n.date, cents: n.cents - share, listCents: n.cents, source: n.source };
  });
  const lodgingCents = listCents - discountCents;

  const fees = (input.fees ?? [])
    .filter((f) => f.required && (f.feeType !== "pet" || pets > 0))
    .map((f) => {
      const cents =
        f.calc === "fixed" ? f.amountCents
        : f.calc === "per_night" ? f.amountCents * dates.length
        : f.calc === "per_guest" ? f.amountCents * (f.feeType === "pet" ? pets : input.guests)
        : bps(lodgingCents, f.percentBps);
      return { name: f.name, feeType: f.feeType, cents: wholeCents(cents, f.name), taxable: f.taxable };
    });
  const feeCents = fees.reduce((a, f) => a + f.cents, 0);
  const taxableCents = lodgingCents + fees.filter((f) => f.taxable).reduce((a, f) => a + f.cents, 0);
  const taxes = (input.taxes ?? []).filter((t) => !t.inclusive).map((t) => ({ name: t.name, rateBps: t.rateBps, cents: bps(taxableCents, t.rateBps) }));
  const taxCents = taxes.reduce((a, t) => a + t.cents, 0);
  // An included tax is the part of the taxable price that is tax: price - price / (1 + rate).
  const includedTaxes = (input.taxes ?? []).filter((t) => t.inclusive).map((t) => ({ name: t.name, rateBps: t.rateBps, cents: taxableCents - Math.round((taxableCents * 10_000) / (10_000 + t.rateBps)) }));
  const totalCents = lodgingCents + feeCents + taxCents;
  if (totalCents > MAX_TOTAL_CENTS || depositCents > MAX_TOTAL_CENTS) throw new PricingError("This stay is too large to price. Choose fewer nights.");

  return {
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    nights,
    nightCount: dates.length,
    minStay,
    lodgingCents,
    discount: rule && discountCents > 0 ? { ...rule, cents: discountCents } : null,
    fees,
    feeCents,
    taxableCents,
    taxes,
    taxCents,
    includedTaxes,
    depositCents,
    totalCents,
    priceToConfirm: !!input.priceToConfirm,
    approx: !!input.approx && !input.priceToConfirm,
  };
}
