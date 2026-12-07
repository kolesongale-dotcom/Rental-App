/**
 * Expenses: Schedule E categories, record with a receipt, amount/date fixed
 * (DB trigger), void, property isolation, and recurring bills recorded once
 * per date by the job (pause skips, end stops).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addDays, addMonths, todayIn } from "@/lib/dates";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import {
  createRecurring,
  expenseCategories,
  expenseTable,
  generateRecurringExpenses,
  recordExpense,
  recurringTable,
  saveCategory,
  setRecurringState,
  updateExpense,
  updateRecurring,
  voidExpense,
} from "@/server/lt/expenses";
import { documentTable } from "@/server/lt/documents";
import { runJob } from "@/server/jobs";
import { buildWorld, signIn } from "../support/fixtures";

let w: Awaited<ReturnType<typeof buildWorld>>;
let owner: StaffContext;
let managerA: StaffContext;
let repairs: string;
let insurance: string;
const today = todayIn("America/New_York");
const PDF = new TextEncoder().encode("%PDF-1.4\n%%EOF\n");

beforeAll(async () => {
  w = await buildWorld();
  ({ ctx: owner } = await signIn(w.owner.id));
  ({ ctx: managerA } = await signIn(w.managerA.id));
  const cats = await expenseCategories(owner);
  repairs = cats.find((c) => c.name === "Repairs")!.id;
  insurance = cats.find((c) => c.name === "Insurance")!.id;
});

describe("categories", () => {
  it("start as the Schedule E lines, once", async () => {
    const cats = await expenseCategories(owner);
    expect(cats.find((c) => c.name === "Repairs")?.scheduleELine).toBe(14);
    expect(cats.find((c) => c.name === "Utilities")?.scheduleELine).toBe(17);
    expect((await expenseCategories(owner)).length).toBe(cats.length);
  });

  it("can be added, renamed and turned off but not duplicated", async () => {
    const { id } = await saveCategory(owner, null, { name: "HOA dues", scheduleELine: 19 });
    await expect(saveCategory(owner, null, { name: "hoa dues" })).rejects.toThrow(/already exists/);
    await saveCategory(owner, id, { name: "HOA fees", scheduleELine: 19, isActive: false });
    expect((await expenseCategories(owner)).some((c) => c.id === id)).toBe(false);
    expect((await expenseCategories(owner, { activeOnly: false })).find((c) => c.id === id)?.name).toBe("HOA fees");
  });
});

describe("expenses", () => {
  let expenseId: string;

  it("records an expense with a receipt", async () => {
    const receipt = new File([PDF], "plumber invoice.pdf", { type: "application/pdf" });
    const e = await recordExpense(owner, { propertyId: w.propA.id, unitId: w.unitA.id, categoryId: repairs, incurredOn: today, amount: "185.50", vendor: "Ace Plumbing" }, receipt);
    expenseId = e.id;
    const row = await db.expense.findUniqueOrThrow({ where: { id: e.id }, include: { documents: true } });
    expect(row).toMatchObject({ amountCents: 18550, vendor: "Ace Plumbing", status: "active" });
    expect(row.documents).toHaveLength(1);
    expect(row.documents[0]).toMatchObject({ type: "receipt", propertyId: w.propA.id });
    // The receipt also shows on the property's Documents tab.
    expect((await documentTable(owner, "property", w.propA.id, {})).data.some((d) => d.owner === "expense")).toBe(true);
    const t = await expenseTable(owner, {});
    expect(t.data.find((x) => x.id === e.id)?.receipts).toHaveLength(1);
    expect(t.stats.thisMonthCents).toBeGreaterThanOrEqual(18550);
  });

  it("refuses bad input", async () => {
    await expect(recordExpense(owner, { propertyId: w.propA.id, categoryId: repairs, incurredOn: addDays(today, 1), amount: "10" })).rejects.toThrow(/future/);
    await expect(recordExpense(owner, { propertyId: w.propA.id, categoryId: repairs, incurredOn: today, amount: "0" })).rejects.toThrow(/greater than \$0/);
    await expect(recordExpense(owner, { propertyId: w.propA.id, unitId: w.unitB.id, categoryId: repairs, incurredOn: today, amount: "10" })).rejects.toThrow(/unit of this property/);
    const fake = new File([new TextEncoder().encode("hello")], "r.pdf");
    await expect(recordExpense(owner, { propertyId: w.propA.id, categoryId: repairs, incurredOn: today, amount: "10" }, fake)).rejects.toThrow(/PDF, JPG, PNG or Word/);
  });

  it("amount, date and property can't change, even directly in the database", async () => {
    await updateExpense(owner, expenseId, { categoryId: repairs, vendor: "Ace Plumbing LLC", reference: "INV-77" });
    expect((await db.expense.findUniqueOrThrow({ where: { id: expenseId } })).vendor).toBe("Ace Plumbing LLC");
    await expect(db.expense.update({ where: { id: expenseId }, data: { amountCents: 1 } })).rejects.toThrow(/never change/);
    await expect(db.expense.delete({ where: { id: expenseId } })).rejects.toThrow(/never deleted/);
  });

  it("void keeps the row but drops it from totals; voided stays voided", async () => {
    const before = (await expenseTable(owner, {})).stats.thisMonthCents;
    await voidExpense(owner, expenseId, { reason: "Entered twice" });
    const after = await expenseTable(owner, {});
    expect(after.stats.thisMonthCents).toBe(before - 18550);
    expect(after.data.find((x) => x.id === expenseId)?.status).toBe("voided");
    await expect(voidExpense(owner, expenseId, { reason: "again" })).rejects.toThrow(/already voided/);
    await expect(updateExpense(owner, expenseId, { categoryId: repairs })).rejects.toThrow(/voided/);
    await expect(db.expense.update({ where: { id: expenseId }, data: { status: "active", voidedAt: null } })).rejects.toThrow();
  });

  it("manager A can't see or touch Property B expenses", async () => {
    const b = await recordExpense(owner, { propertyId: w.propB.id, categoryId: repairs, incurredOn: today, amount: "50" });
    expect((await expenseTable(managerA, {})).data.some((x) => x.id === b.id)).toBe(false);
    await expect(recordExpense(managerA, { propertyId: w.propB.id, categoryId: repairs, incurredOn: today, amount: "5" })).rejects.toThrow();
    await expect(updateExpense(managerA, b.id, { categoryId: repairs })).rejects.toBeInstanceOf(NotFoundError);
    await expect(voidExpense(managerA, b.id, { reason: "x" })).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("recurring bills", () => {
  it("records past-due dates right away, then each date once", async () => {
    const start = addMonths(today, -2);
    const r = await createRecurring(owner, { propertyId: w.propA.id, categoryId: insurance, amount: "120", vendor: "State Farm", everyCount: 1, everyUnit: "month", startDate: start });
    expect(r.recordedNow).toBe(3); // two months ago, last month, today
    const recorded = () => db.expense.count({ where: { recurringExpenseId: r.id } });
    await generateRecurringExpenses();
    await runJob("expenses");
    expect(await recorded()).toBe(3);
    const def = await db.recurringExpense.findUniqueOrThrow({ where: { id: r.id } });
    expect(def.occurrences).toBe(3);
    expect(def.nextDueOn?.toISOString().slice(0, 10)).toBe(addMonths(start, 3));
    // The job on the next due date records exactly one more.
    await generateRecurringExpenses(new Date(`${addMonths(start, 3)}T17:00:00Z`));
    expect(await recorded()).toBe(4);
  });

  it("future bills wait; edits apply to dates not yet recorded", async () => {
    const r = await createRecurring(owner, { propertyId: w.propA.id, categoryId: insurance, amount: "300", everyCount: 3, everyUnit: "month", startDate: addDays(today, 5) });
    expect(r.recordedNow).toBe(0);
    await updateRecurring(owner, r.id, { categoryId: insurance, amount: "310", vendor: "Allstate" });
    const t = await recurringTable(owner, {});
    expect(t.data.find((x) => x.id === r.id)).toMatchObject({ amountCents: 31000, vendor: "Allstate", state: "active", nextDueOn: addDays(today, 5) });
  });

  it("pause stops new dates, resume skips the missed ones, end stops for good", async () => {
    const r = await createRecurring(owner, { propertyId: w.propA.id, categoryId: repairs, amount: "40", vendor: "Lawn Co", everyCount: 1, everyUnit: "week", startDate: addDays(today, -14) });
    expect(r.recordedNow).toBe(3);
    await setRecurringState(owner, r.id, { action: "pause" });
    await generateRecurringExpenses(new Date(Date.now() + 15 * 86_400_000));
    expect(await db.expense.count({ where: { recurringExpenseId: r.id } })).toBe(3);
    expect((await recurringTable(owner, { state: "paused" })).data.map((x) => x.id)).toContain(r.id);
    await setRecurringState(owner, r.id, { action: "resume" });
    expect(await db.expense.count({ where: { recurringExpenseId: r.id } })).toBe(3); // nothing new is due today
    await setRecurringState(owner, r.id, { action: "end" });
    await generateRecurringExpenses(new Date(Date.now() + 30 * 86_400_000));
    expect(await db.expense.count({ where: { recurringExpenseId: r.id } })).toBe(3);
    expect((await recurringTable(owner, {})).data.map((x) => x.id)).not.toContain(r.id);
  });

  it("manager A can't add or change Property B bills", async () => {
    await expect(createRecurring(managerA, { propertyId: w.propB.id, categoryId: repairs, amount: "10", everyCount: 1, everyUnit: "month", startDate: today })).rejects.toThrow();
    const b = await createRecurring(owner, { propertyId: w.propB.id, categoryId: repairs, amount: "10", everyCount: 1, everyUnit: "month", startDate: addDays(today, 3) });
    await expect(setRecurringState(managerA, b.id, { action: "pause" })).rejects.toBeInstanceOf(NotFoundError);
    expect((await recurringTable(managerA, {})).data.map((x) => x.id)).not.toContain(b.id);
  });
});
