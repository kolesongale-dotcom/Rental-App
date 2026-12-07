import { describe, expect, it } from "vitest";
import { allocatePayment, reminderFor } from "@/lib/payments/allocate";

const open = [
  { id: "feb", number: "INV-2027-0002", dueDate: "2027-02-01", balanceCents: 100_000 },
  { id: "jan", number: "INV-2027-0001", dueDate: "2027-01-01", balanceCents: 40_000 },
  { id: "mar", number: "INV-2027-0003", dueDate: "2027-03-01", balanceCents: 100_000 },
];

describe("allocatePayment", () => {
  it("pays the oldest invoice first", () => {
    expect(allocatePayment(open, 90_000)).toEqual([
      { invoiceId: "jan", amountCents: 40_000 },
      { invoiceId: "feb", amountCents: 50_000 },
    ]);
  });

  it("pays the chosen invoice first, then oldest", () => {
    expect(allocatePayment(open, 120_000, "mar")).toEqual([
      { invoiceId: "mar", amountCents: 100_000 },
      { invoiceId: "jan", amountCents: 20_000 },
    ]);
  });

  it("refuses more than the lease owes, zero and fractional cents", () => {
    expect(allocatePayment(open, 240_001)).toBeNull();
    expect(allocatePayment(open, 240_000)).toHaveLength(3);
    expect(allocatePayment(open, 0)).toBeNull();
    expect(allocatePayment(open, 10.5)).toBeNull();
    expect(allocatePayment([], 100)).toBeNull();
  });

  it("allocations always add up to the payment", () => {
    for (const amount of [1, 39_999, 40_000, 40_001, 139_999, 240_000]) {
      const a = allocatePayment(open, amount)!;
      expect(a.reduce((s, x) => s + x.amountCents, 0)).toBe(amount);
      expect(a.every((x) => x.amountCents > 0)).toBe(true);
    }
  });
});

describe("reminderFor", () => {
  const s = { daysBefore: 3, overdueDays: [1, 3, 7] };
  it("before, on and after the due date", () => {
    expect(reminderFor("2027-01-05", "2027-01-02", s)).toEqual({ type: "upcoming", days: 3 });
    expect(reminderFor("2027-01-05", "2027-01-03", s)).toBeNull();
    expect(reminderFor("2027-01-05", "2027-01-05", s)).toEqual({ type: "due_today", days: 0 });
    expect(reminderFor("2027-01-05", "2027-01-06", s)).toEqual({ type: "overdue", days: 1 });
    expect(reminderFor("2027-01-05", "2027-01-07", s)).toBeNull();
    expect(reminderFor("2027-01-05", "2027-01-12", s)).toEqual({ type: "overdue", days: 7 });
    expect(reminderFor("2027-01-05", "2027-01-13", s)).toBeNull();
  });
  it("across month ends, and 0 days before turns the early reminder off", () => {
    expect(reminderFor("2027-03-01", "2027-02-26", s)).toEqual({ type: "upcoming", days: 3 });
    expect(reminderFor("2027-01-31", "2027-02-07", s)).toEqual({ type: "overdue", days: 7 });
    expect(reminderFor("2027-01-05", "2027-01-05", { daysBefore: 0, overdueDays: [] })).toEqual({ type: "due_today", days: 0 });
    expect(reminderFor("2027-01-05", "2027-01-02", { daysBefore: 0, overdueDays: [] })).toBeNull();
  });
});
