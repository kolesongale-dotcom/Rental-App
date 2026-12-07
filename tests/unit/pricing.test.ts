import { describe, expect, it } from "vitest";
import { nightRate, PricingError, quoteStay, rangesOverlap, stayDiscount, stayNights, type FeeInput, type QuoteInput } from "@/lib/stays/pricing";

const base: QuoteInput = { checkIn: "2027-07-01", checkOut: "2027-07-04", baseNightlyCents: 20000, guests: 2, maxGuests: 4 };
const fee = (f: Partial<FeeInput>): FeeInput => ({ name: "Fee", feeType: "other", calc: "fixed", amountCents: 0, percentBps: 0, taxable: true, required: true, ...f });

describe("stay dates", () => {
  it("counts nights with check-out exclusive", () => {
    expect(stayNights("2027-02-27", "2027-03-02")).toEqual(["2027-02-27", "2027-02-28", "2027-03-01"]);
    expect(() => stayNights("2027-03-02", "2027-03-02")).toThrow(PricingError);
    expect(() => stayNights("2027-01-01", "2028-01-02")).toThrow(/at most 365/);
  });

  it("back-to-back stays don't overlap; shared nights do", () => {
    expect(rangesOverlap("2027-07-01", "2027-07-04", "2027-07-04", "2027-07-06")).toBe(false);
    expect(rangesOverlap("2027-07-01", "2027-07-04", "2027-07-03", "2027-07-06")).toBe(true);
    expect(rangesOverlap("2027-07-01", "2027-07-10", "2027-07-03", "2027-07-04")).toBe(true);
  });
});

describe("nightly rates", () => {
  const seasons = [
    { name: "Summer", startDate: "2027-06-15", endDate: "2027-09-01", adjustmentBps: 2500, priority: 1 },
    { name: "July 4th", startDate: "2027-07-03", endDate: "2027-07-05", nightlyCents: 40000, minStay: 3, priority: 5 },
  ];
  it("uses the highest-priority season covering the night, else the base", () => {
    expect(nightRate("2027-06-14", 20000, seasons)).toMatchObject({ cents: 20000, source: "Base rate" });
    expect(nightRate("2027-07-01", 20000, seasons)).toMatchObject({ cents: 25000, source: "Summer" });
    expect(nightRate("2027-07-04", 20000, seasons)).toMatchObject({ cents: 40000, source: "July 4th", minStay: 3 });
    expect(nightRate("2027-07-05", 20000, seasons).source).toBe("Summer"); // end date is exclusive
  });

  it("a season's minimum stay applies when any night falls in it", () => {
    expect(() => quoteStay({ ...base, checkIn: "2027-07-04", checkOut: "2027-07-06", seasons })).toThrow(/shortest stay for these dates is 3/);
    const q = quoteStay({ ...base, checkIn: "2027-07-02", checkOut: "2027-07-05", seasons });
    expect(q.nights.map((n) => n.cents)).toEqual([25000, 40000, 40000]);
    expect(q.lodgingCents).toBe(105000);
  });

  it("negative adjustments lower the rate and round to the cent", () => {
    expect(nightRate("2027-01-10", 12345, [{ name: "Winter", startDate: "2027-01-01", endDate: "2027-03-01", adjustmentBps: -1500 }]).cents).toBe(10493);
  });
});

describe("length-of-stay discounts", () => {
  it("monthly from 28 nights, weekly from 7, never both", () => {
    expect(stayDiscount(6, 1000, 2000)).toBeNull();
    expect(stayDiscount(7, 1000, 2000)).toMatchObject({ bps: 1000 });
    expect(stayDiscount(28, 1000, 2000)).toMatchObject({ bps: 2000 });
    expect(stayDiscount(28, 1000, 0)).toMatchObject({ bps: 1000 });
  });

  it("spreads the discount over the nights so the night lines add up", () => {
    const q = quoteStay({ ...base, checkIn: "2027-07-01", checkOut: "2027-07-08", baseNightlyCents: 10001, weeklyDiscountBps: 1000 });
    expect(q.discount).toMatchObject({ cents: 7001 });
    expect(q.nights.reduce((a, n) => a + n.cents, 0)).toBe(q.lodgingCents);
    expect(q.lodgingCents).toBe(70007 - 7001);
  });
});

describe("fees, taxes and totals", () => {
  it("charges required fees; pet fees only with pets", () => {
    const fees = [
      fee({ name: "Cleaning", feeType: "cleaning", amountCents: 12500, taxable: false }),
      fee({ name: "Pet", feeType: "pet", calc: "per_guest", amountCents: 2500 }),
      fee({ name: "Linens", calc: "per_night", amountCents: 1000 }),
      fee({ name: "Hot tub", amountCents: 5000, required: false }),
    ];
    expect(quoteStay({ ...base, fees }).fees.map((f) => [f.name, f.cents])).toEqual([["Cleaning", 12500], ["Linens", 3000]]);
    expect(quoteStay({ ...base, fees, pets: 2 }).fees.map((f) => [f.name, f.cents])).toEqual([["Cleaning", 12500], ["Pet", 5000], ["Linens", 3000]]);
  });

  it("taxes lodging plus taxable fees; inclusive taxes are disclosed, not added", () => {
    const q = quoteStay({
      ...base,
      fees: [fee({ name: "Cleaning", feeType: "cleaning", amountCents: 10000, taxable: false }), fee({ name: "Service", calc: "percentage", percentBps: 500 })],
      taxes: [{ name: "State occupancy tax", rateBps: 600, inclusive: false }, { name: "Included city tax", rateBps: 100, inclusive: true }],
    });
    expect(q.lodgingCents).toBe(60000);
    expect(q.fees.find((f) => f.name === "Service")?.cents).toBe(3000);
    expect(q.taxableCents).toBe(63000);
    expect(q.taxes[0].cents).toBe(3780);
    expect(q.includedTaxes[0].cents).toBe(624); // 63000 - 63000/1.01
    expect(q.totalCents).toBe(60000 + 13000 + 3780);
  });

  it("refuses too many guests, a too-long stay and bad amounts", () => {
    expect(() => quoteStay({ ...base, guests: 5 })).toThrow(/sleeps up to 4/);
    expect(() => quoteStay({ ...base, maxStay: 2 })).toThrow(/longest stay is 2/);
    expect(() => quoteStay({ ...base, minStay: 4 })).toThrow(/shortest stay for these dates is 4/);
    expect(() => quoteStay({ ...base, baseNightlyCents: -1 })).toThrow(PricingError);
    expect(quoteStay({ ...base, securityDepositCents: 30000 })).toMatchObject({ depositCents: 30000, totalCents: 60000 });
  });
});
