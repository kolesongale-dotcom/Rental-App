/**
 * Listing rules shared by the pages and the services (pure). Adapted from Openfront
 * Rental's listing readiness and effective rate plan (MIT), simplified for one company.
 */

export type PlanLike = { id: string; name: string; status: "active" | "inactive"; isDefault: boolean; baseNightlyCents: number; minStay: number | null; maxStay: number | null; weeklyDiscountBps: number; monthlyDiscountBps: number; cancellationPolicyId: string | null };
export type ListingLike = { baseNightlyCents: number; minStay: number; maxStay: number | null; cancellationPolicyId: string | null };

/**
 * What a stay on this listing is priced with: the default active rate plan if there is one,
 * otherwise the first active plan, otherwise the listing's own base rate and rules.
 */
export function effectivePricing<P extends PlanLike>(listing: ListingLike, plans: P[]) {
  const active = plans.filter((p) => p.status === "active");
  const plan = active.find((p) => p.isDefault) ?? active[0] ?? null;
  return {
    plan,
    baseNightlyCents: plan ? plan.baseNightlyCents : listing.baseNightlyCents,
    minStay: plan?.minStay ?? listing.minStay,
    maxStay: plan ? (plan.maxStay ?? listing.maxStay) : listing.maxStay,
    weeklyDiscountBps: plan?.weeklyDiscountBps ?? 0,
    monthlyDiscountBps: plan?.monthlyDiscountBps ?? 0,
    cancellationPolicyId: plan?.cancellationPolicyId ?? listing.cancellationPolicyId,
  };
}

export type ReadinessCheck = { id: string; label: string; ready: boolean; detail: string };

/** The checks a listing should pass before guests can book it. Only "rate" blocks publishing. */
export function listingReadiness(l: {
  title: string;
  description: string | null;
  nightlyCents: number;
  cancellationPolicyId: string | null;
  paymentLinkUrl: string | null;
  houseRules: string[];
  unitCapacity: number | null;
}): ReadinessCheck[] {
  return [
    { id: "content", label: "Description", ready: !!l.title.trim() && (l.description ?? "").trim().length >= 40, detail: "Write at least a few sentences guests will read." },
    { id: "rate", label: "Nightly rate", ready: l.nightlyCents > 0, detail: "Set a nightly rate above $0, on the listing or a rate plan." },
    { id: "policy", label: "Cancellation policy", ready: !!l.cancellationPolicyId, detail: "Choose the cancellation terms guests agree to." },
    { id: "payment", label: "Payment link", ready: !!l.paymentLinkUrl, detail: "Paste the link guests use to pay (Stripe, PayPal, Venmo…)." },
    { id: "rules", label: "House rules", ready: l.houseRules.length > 0, detail: "List the rules guests accept when booking." },
    { id: "capacity", label: "Sleeps", ready: (l.unitCapacity ?? 0) > 0, detail: "Set how many guests the unit sleeps (on the unit)." },
  ];
}

export const BOOKING_MODE_LABELS = { instant: "Instant book", request: "Request to book" } as const;
export const LISTING_STATUS_LABELS = { draft: "Draft", published: "Published", paused: "Paused", archived: "Archived" } as const;
export const FEE_TYPE_LABELS = { cleaning: "Cleaning", pet: "Pet", extra_guest: "Extra guest", other: "Other" } as const;
export const FEE_CALC_LABELS = { fixed: "Per stay", per_night: "Per night", per_guest: "Per guest (per pet for pet fees)", percentage: "Percent of nightly total" } as const;
export const CANCELLATION_TYPE_LABELS = { flexible: "Flexible", moderate: "Moderate", strict: "Strict", custom: "Custom" } as const;
export const BLOCK_REASON_LABELS = { reservation: "Reservation", quote_hold: "Checkout hold", owner_block: "Owner hold", preparation: "Preparation", maintenance: "Maintenance", lease: "Lease" } as const;

/** "2 nights min · 14 max" style text. */
export function stayLengthText(min: number, max: number | null) {
  return max ? `${min}–${max} nights` : `${min}+ nights`;
}

/** Basis points as a percent string: 1250 → "12.5%". */
export function bpsText(bps: number) {
  return `${Number((bps / 100).toFixed(2))}%`;
}

/** "12.5" → 1250 basis points; null for blank or invalid. */
export function percentToBps(s: string | number | null | undefined): number | null {
  if (s == null || String(s).trim() === "") return null;
  const n = Number(String(s).replace(/[%\s]/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

/** "16:00" → "4:00 PM" (U.S. format, D-024). */
export function timeText(hhmm: string) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return hhmm;
  const h = Number(m[1]);
  return `${((h + 11) % 12) + 1}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}

/** Bed types for the bedroom cards on a unit's booking page (D-085). */
export const BED_TYPES = ["King", "Queen", "Full", "Twin", "Bunk Bed", "Sofa Bed", "Daybed", "Futon", "Crib", "Air Mattress"] as const;
export type BedType = (typeof BED_TYPES)[number];
export type Bedroom = { name: string; beds: BedType[] };
