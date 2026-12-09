import { describe, expect, it } from "vitest";
import { changeoverProblem, changeoverText, fillRanges, fromPerNight, inYearWindow, priceNights, rangeNights, weekdayOf } from "@/lib/stays/range-pricing";

const sat = "2027-06-05"; // a Saturday
const rule = { changeoverOn: true, checkInWeekday: 6, checkOutWeekday: 6, changeoverFrom: "06-01", changeoverTo: "09-07" };

describe("date-range prices (D-085)", () => {
  it("splits a range's total so the nights add up exactly", () => {
    const n = rangeNights({ startDate: sat, endDate: "2027-06-12", totalCents: 275000 });
    expect(n).toHaveLength(7);
    expect(n.reduce((a, x) => a + x.cents, 0)).toBe(275000);
    expect(n[6].cents).toBe(275000 - 6 * Math.floor(275000 / 7));
  });

  it("a stay made of whole ranges costs exactly their totals", () => {
    const ranges = [
      { startDate: sat, endDate: "2027-06-12", totalCents: 250000 },
      { startDate: "2027-06-12", endDate: "2027-06-19", totalCents: 275000 },
    ];
    const r = priceNights({ checkIn: sat, checkOut: "2027-06-19", ranges, nightlyCents: 0 })!;
    expect(r.nights.reduce((a, x) => a + x.cents, 0)).toBe(525000);
    expect(r.approx).toBe(false);
  });

  it("part of a range is pro-rated and marked approximate; loose nights use the nightly price", () => {
    const ranges = [{ startDate: sat, endDate: "2027-06-12", totalCents: 70000 }];
    const r = priceNights({ checkIn: "2027-06-10", checkOut: "2027-06-14", ranges, nightlyCents: 12000 })!;
    expect(r.nights.map((x) => x.cents)).toEqual([10000, 10000, 12000, 12000]);
    expect(r.approx).toBe(true);
  });

  it("without a price for every night it's 'to be confirmed'; long stays can use the monthly price", () => {
    expect(priceNights({ checkIn: sat, checkOut: "2027-06-08", ranges: [], nightlyCents: 0 })).toBeNull();
    const m = priceNights({ checkIn: "2027-01-01", checkOut: "2027-01-31", ranges: [], nightlyCents: 0, monthlyCents: 300000 })!;
    expect(m.nights).toHaveLength(30);
    expect(m.nights.reduce((a, x) => a + x.cents, 0)).toBe(300000);
    expect(priceNights({ checkIn: "2027-01-01", checkOut: "2027-01-10", ranges: [], nightlyCents: 0, monthlyCents: 300000 })).toBeNull();
  });

  it("the changeover rule applies only inside its part of the year", () => {
    expect(weekdayOf(sat)).toBe(6);
    expect(changeoverProblem(rule, sat, "2027-06-12")).toBeNull();
    expect(changeoverProblem(rule, "2027-06-07", "2027-06-12")).toMatch(/Saturday to Saturday/);
    expect(changeoverProblem(rule, sat, "2027-06-10")).toMatch(/Saturday to Saturday/);
    expect(changeoverProblem(rule, "2027-10-06", "2027-10-08")).toBeNull(); // off-season: any day
    expect(changeoverProblem({ ...rule, changeoverOn: false }, "2027-06-07", "2027-06-08")).toBeNull();
    expect(inYearWindow("2027-12-28", "12-15", "01-10")).toBe(true); // wraps past New Year
    expect(inYearWindow("2027-02-01", "12-15", "01-10")).toBe(false);
    expect(changeoverText(rule)).toBe("Saturday to Saturday, Jun 1 – Sep 7");
  });

  it("fill weeks makes back-to-back Saturday weeks, or Monday–Friday stays", () => {
    const weeks = fillRanges({ from: "2027-06-01", until: "2027-09-04", inDay: 6, outDay: 6 });
    expect(weeks[0]).toEqual({ startDate: sat, endDate: "2027-06-12" });
    expect(weeks.at(-1)).toEqual({ startDate: "2027-08-28", endDate: "2027-09-04" });
    expect(weeks).toHaveLength(13);
    const weekdays = fillRanges({ from: "2027-06-01", until: "2027-06-20", inDay: 1, outDay: 5 });
    expect(weekdays).toEqual([
      { startDate: "2027-06-07", endDate: "2027-06-11" },
      { startDate: "2027-06-14", endDate: "2027-06-18" },
    ]);
  });

  it("'from $X / night' is the cheapest future night", () => {
    const ranges = [{ startDate: sat, endDate: "2027-06-12", totalCents: 140000 }, { startDate: "2020-01-04", endDate: "2020-01-11", totalCents: 7000 }];
    expect(fromPerNight(ranges, 0, "2027-01-01")).toBe(20000);
    expect(fromPerNight(ranges, 15000, "2027-01-01")).toBe(15000);
    expect(fromPerNight([], 0, "2027-01-01")).toBeNull();
  });
});
