import { describe, expect, it } from "vitest";
import { addMonths, addDays, daysInMonth, todayIn, withDay } from "@/lib/dates";
import { parseDollars, formatCents } from "@/lib/money";
import { billingLabel, monthlyEquivalentCents, rentSchedule, type LeaseTerms } from "@/lib/leases/schedule";

const base: LeaseTerms = {
  startDate: "2027-01-01",
  endDate: "2027-12-31",
  rentCents: 150_000,
  interval: "month",
  count: 1,
  strategy: "advance",
  dueDay: 1,
  prorate: true,
};

describe("dates", () => {
  it("adds months without overflow and clamps due days", () => {
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2027-11-15", 3)).toBe("2028-02-15");
    expect(withDay("2027-02-01", 31)).toBe("2027-02-28");
    expect(addDays("2027-12-31", 1)).toBe("2028-01-01");
    expect(daysInMonth(2027, 2)).toBe(28);
  });

  it("computes today in the company time zone, not UTC", () => {
    // 11:30 pm in New York on Jan 31 is already Feb 1 in UTC (risk R-9).
    const lateNight = new Date("2027-02-01T04:30:00Z");
    expect(todayIn("America/New_York", lateNight)).toBe("2027-01-31");
  });
});

describe("money", () => {
  it("parses dollars into integer cents", () => {
    expect(parseDollars("1,250.50")).toBe(125050);
    expect(parseDollars("$1250")).toBe(125000);
    expect(parseDollars("0.1")).toBe(10);
    expect(parseDollars("12.345")).toBeNull();
    expect(parseDollars("abc")).toBeNull();
    expect(formatCents(125050)).toBe("$1,250.50");
  });
});

describe("rent schedule", () => {
  it("a 12-month lease starting on the 1st has 12 full periods", () => {
    const s = rentSchedule(base, "2030-01-01");
    expect(s).toHaveLength(12);
    expect(s[0]).toMatchObject({ periodStart: "2027-01-01", periodEnd: "2027-01-31", dueDate: "2027-01-01", amountCents: 150_000, description: "Rent – January 2027" });
    expect(s[11]).toMatchObject({ periodStart: "2027-12-01", periodEnd: "2027-12-31" });
    expect(s.every((p) => !p.prorated)).toBe(true);
  });

  it("stops at the horizon", () => {
    expect(rentSchedule(base, "2027-03-31").map((p) => p.periodStart)).toEqual(["2027-01-01", "2027-02-01", "2027-03-01"]);
  });

  it("prorates a mid-month start and bills the stub on move-in day", () => {
    const s = rentSchedule({ ...base, startDate: "2027-01-15", endDate: "2028-01-14" }, "2027-02-28");
    // Jan 15–31 = 17 of 31 days → 150000 * 17 / 31 = 82258.06 → 82258
    expect(s[0]).toMatchObject({ periodStart: "2027-01-15", periodEnd: "2027-01-31", dueDate: "2027-01-15", amountCents: 82258, prorated: true });
    expect(s[1]).toMatchObject({ periodStart: "2027-02-01", periodEnd: "2027-02-28", dueDate: "2027-02-01", amountCents: 150_000 });
  });

  it("prorates a mid-month end", () => {
    const s = rentSchedule({ ...base, startDate: "2027-01-15", endDate: "2028-01-14" }, "2030-01-01");
    const last = s[s.length - 1];
    // Jan 1–14, 2028 = 14 of 31 days → 67741.9 → 67742
    expect(last).toMatchObject({ periodStart: "2028-01-01", periodEnd: "2028-01-14", amountCents: 67742, prorated: true });
    expect(s).toHaveLength(13);
  });

  it("without proration follows OpenKOS: start after the due day skips to next month", () => {
    const s = rentSchedule({ ...base, startDate: "2027-01-15", prorate: false, dueDay: 1 }, "2027-03-31");
    expect(s.map((p) => [p.periodStart, p.amountCents])).toEqual([
      ["2027-02-01", 150_000],
      ["2027-03-01", 150_000],
    ]);
    const s2 = rentSchedule({ ...base, startDate: "2027-01-03", prorate: false, dueDay: 5 }, "2027-01-31");
    expect(s2[0]).toMatchObject({ periodStart: "2027-01-01", dueDate: "2027-01-05", amountCents: 150_000 });
  });

  it("clamps the due day to short months", () => {
    const s = rentSchedule({ ...base, dueDay: 31 }, "2027-04-30");
    expect(s.map((p) => p.dueDate)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
  });

  it("arrears: due after the period is used", () => {
    const s = rentSchedule({ ...base, strategy: "arrears", dueDay: 5 }, "2027-02-28");
    expect(s.map((p) => p.dueDate)).toEqual(["2027-02-05", "2027-03-05"]);
    const stub = rentSchedule({ ...base, startDate: "2027-01-20", strategy: "arrears", dueDay: 1 }, "2027-01-31");
    expect(stub[0].dueDate).toBe("2027-02-01");
  });

  it("multi-month and yearly periods", () => {
    const q = rentSchedule({ ...base, count: 3, rentCents: 450_000 }, "2030-01-01");
    expect(q.map((p) => p.periodStart)).toEqual(["2027-01-01", "2027-04-01", "2027-07-01", "2027-10-01"]);
    expect(q[0].periodEnd).toBe("2027-03-31");
    const y = rentSchedule({ ...base, interval: "year", rentCents: 1_800_000, endDate: "2028-12-31" }, "2030-01-01");
    expect(y.map((p) => [p.periodStart, p.periodEnd])).toEqual([
      ["2027-01-01", "2027-12-31"],
      ["2028-01-01", "2028-12-31"],
    ]);
  });

  it("weekly leases step by weeks (fixes an OpenKOS bug)", () => {
    const w = rentSchedule({ ...base, interval: "week", rentCents: 40_000, startDate: "2027-01-06", endDate: "2027-01-31" }, "2027-12-31");
    expect(w.map((p) => p.periodStart)).toEqual(["2027-01-06", "2027-01-13", "2027-01-20", "2027-01-27"]);
    // last week Jan 27–31 = 5 of 7 days
    expect(w[3]).toMatchObject({ periodEnd: "2027-01-31", amountCents: 28571, prorated: true });
  });

  it("open-ended (month-to-month) leases run until the horizon", () => {
    expect(rentSchedule({ ...base, endDate: null }, "2028-06-30")).toHaveLength(18);
  });

  it("the sum of a prorated lease never exceeds full months", () => {
    const s = rentSchedule({ ...base, startDate: "2027-03-17", endDate: "2028-03-16" }, "2030-01-01");
    const total = s.reduce((a, p) => a + p.amountCents, 0);
    expect(Math.abs(total - 12 * 150_000)).toBeLessThan(3_000); // ≈ 12 months
  });

  it("labels and monthly equivalent", () => {
    expect(billingLabel("month", 1)).toBe("/month");
    expect(billingLabel("month", 3)).toBe("/ 3 months");
    expect(monthlyEquivalentCents(40_000, "week", 1)).toBe(173333);
    expect(monthlyEquivalentCents(1_800_000, "year", 1)).toBe(150_000);
  });
});
