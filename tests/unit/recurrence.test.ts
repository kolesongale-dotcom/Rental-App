import { describe, expect, it } from "vitest";
import { dueOccurrences, everyText, indexOnOrAfter, MAX_CATCH_UP, occurrenceAt, type Schedule } from "@/lib/expenses/recurrence";

const monthly = (startDate: string, endDate: string | null = null): Schedule => ({ startDate, endDate, everyCount: 1, everyUnit: "month" });

describe("recurring expense dates", () => {
  it("counts from the start date, so month ends don't drift", () => {
    const s = monthly("2027-01-31");
    expect([0, 1, 2, 3].map((k) => occurrenceAt(s, k))).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
  });

  it("weeks, quarters and years", () => {
    expect(occurrenceAt({ startDate: "2027-01-01", endDate: null, everyCount: 2, everyUnit: "week" }, 3)).toBe("2027-02-12");
    expect(occurrenceAt({ startDate: "2027-01-15", endDate: null, everyCount: 3, everyUnit: "month" }, 2)).toBe("2027-07-15");
    expect(occurrenceAt({ startDate: "2028-02-29", endDate: null, everyCount: 1, everyUnit: "year" }, 1)).toBe("2029-02-28");
  });

  it("lists due dates up to today and the next one", () => {
    expect(dueOccurrences(monthly("2027-01-10"), 0, "2027-03-09")).toEqual({ dates: ["2027-01-10", "2027-02-10"], nextIndex: 2, nextDate: "2027-03-10" });
    expect(dueOccurrences(monthly("2027-01-10"), 2, "2027-03-10").dates).toEqual(["2027-03-10"]);
    expect(dueOccurrences(monthly("2027-05-01"), 0, "2027-03-10")).toEqual({ dates: [], nextIndex: 0, nextDate: "2027-05-01" });
  });

  it("stops at the end date", () => {
    expect(dueOccurrences(monthly("2027-01-10", "2027-02-20"), 0, "2027-06-01")).toEqual({ dates: ["2027-01-10", "2027-02-10"], nextIndex: 2, nextDate: null });
  });

  it("caps a long catch-up", () => {
    const r = dueOccurrences({ startDate: "2000-01-01", endDate: null, everyCount: 1, everyUnit: "week" }, 0, "2027-01-01");
    expect(r.dates).toHaveLength(MAX_CATCH_UP);
    expect(r.nextDate).toBe(occurrenceAt({ startDate: "2000-01-01", endDate: null, everyCount: 1, everyUnit: "week" }, MAX_CATCH_UP));
  });

  it("finds the first date on or after a day (resume)", () => {
    expect(indexOnOrAfter(monthly("2027-01-10"), "2027-04-10")).toBe(3);
    expect(indexOnOrAfter(monthly("2027-01-10"), "2027-04-11")).toBe(4);
  });

  it("describes the schedule", () => {
    expect(everyText(1, "month")).toBe("Monthly");
    expect(everyText(3, "month")).toBe("Quarterly");
    expect(everyText(2, "week")).toBe("Every 2 weeks");
  });
});
