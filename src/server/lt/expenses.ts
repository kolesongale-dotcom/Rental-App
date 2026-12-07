import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { authorize, can, canProperty } from "@/lib/permissions/authorize";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import { db } from "@/lib/db";
import { fromDb, isISODate, todayIn, toDb, type ISODate } from "@/lib/dates";
import { parseDollars } from "@/lib/money";
import { DEFAULT_CATEGORIES, dueOccurrences, indexOnOrAfter, RECURRENCE_UNITS, type Schedule } from "@/lib/expenses/recurrence";
import type { ExpenseStatus, Prisma } from "@/generated/prisma/client";
import { companyToday } from "../company";
import { ValidationError } from "../errors";
import { readUpload, saveUpload, type Upload } from "../files";
import { paginate, tableParams } from "../table";

/**
 * Expenses (adapted from OpenKOS expenses + recurring expenses, Apache-2.0).
 * Amount, date and property are fixed once recorded (a DB trigger enforces
 * it): to fix a mistake, void the expense and record it again.
 */

const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || null);

const dollars = z.string().transform((v, c) => {
  const cents = parseDollars(v);
  if (cents === null || cents <= 0) {
    c.addIssue({ code: "custom", message: "Enter an amount greater than $0." });
    return z.NEVER;
  }
  return cents;
});

// ───────────────────────── Categories ─────────────────────────

/** Give a company the Schedule E categories the first time expenses are used. */
export async function ensureCategories(companyId: string) {
  const n = await db.expenseCategory.count({ where: { companyId } });
  if (n) return;
  await db.expenseCategory.createMany({
    data: DEFAULT_CATEGORIES.map((c, i) => ({ companyId, name: c.name, scheduleELine: c.line, sortOrder: i })),
    skipDuplicates: true,
  });
}

export async function expenseCategories(ctx: StaffContext, { activeOnly = true } = {}) {
  authorize(ctx, "expenses.view");
  await ensureCategories(ctx.companyId);
  return scopedDb(ctx).expenseCategory.findMany({
    where: activeOnly ? { isActive: true } : {},
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, scheduleELine: true, isActive: true, _count: { select: { expenses: true } } },
  });
}

export const categoryInput = z
  .object({
    name: z.string().trim().min(1, "Enter a name.").max(60),
    scheduleELine: z
      .union([z.number(), z.string()])
      .optional()
      .transform((v, c) => {
        if (v === undefined || v === "") return null;
        const n = Number(v);
        if (!Number.isInteger(n) || n < 5 || n > 19) {
          c.addIssue({ code: "custom", message: "Schedule E expense lines are 5 to 19." });
          return z.NEVER;
        }
        return n;
      }),
    isActive: z.boolean().default(true),
  })
  .strict();

/** Add or change a category. Categories are never deleted (old expenses point at them); turn them off instead. */
export async function saveCategory(ctx: StaffContext, id: string | null, input: z.input<typeof categoryInput>, ip?: string) {
  authorize(ctx, "expenses.update");
  const v = categoryInput.parse(input);
  const sdb = scopedDb(ctx);
  const clash = await sdb.expenseCategory.findFirst({ where: { name: { equals: v.name, mode: "insensitive" }, ...(id ? { NOT: { id } } : {}) }, select: { id: true } });
  if (clash) throw new ValidationError("A category with this name already exists.", "name");
  let targetId = id;
  if (id) {
    const found = await sdb.expenseCategory.findFirst({ where: { id }, select: { id: true } });
    if (!found) throw new NotFoundError();
    await sdb.expenseCategory.update({ where: { id }, data: v });
  } else {
    const last = await sdb.expenseCategory.aggregate({ _max: { sortOrder: true } });
    targetId = (await sdb.expenseCategory.create({ data: { ...v, companyId: ctx.companyId, sortOrder: (last._max.sortOrder ?? 0) + 1 }, select: { id: true } })).id;
  }
  await audit({ action: id ? "expense_categories.update" : "expense_categories.create", actorId: ctx.userId, companyId: ctx.companyId, targetType: "expense_category", targetId: targetId!, meta: v, ip });
  return { id: targetId! };
}

// ───────────────────────── Record / edit / void ─────────────────────────

const where = {
  propertyId: z.string().min(1, "Choose a property.").max(40),
  unitId: z.string().max(40).optional().transform((v) => v || null),
  categoryId: z.string().min(1, "Choose a category.").max(40),
};

export const expenseInput = z
  .object({
    ...where,
    incurredOn: z.string().refine(isISODate, "Enter the date of the expense."),
    amount: dollars,
    vendor: opt(120),
    description: opt(300),
    notes: opt(1000),
    reference: opt(60),
  })
  .strict();

async function checkPlace(ctx: StaffContext, d: { propertyId: string; unitId: string | null; categoryId: string }) {
  const sdb = scopedDb(ctx);
  const [property, unit, category] = await Promise.all([
    sdb.property.findFirst({ where: { id: d.propertyId, deletedAt: null }, select: { id: true } }),
    d.unitId ? sdb.unit.findFirst({ where: { id: d.unitId, propertyId: d.propertyId, deletedAt: null }, select: { id: true } }) : null,
    sdb.expenseCategory.findFirst({ where: { id: d.categoryId, isActive: true }, select: { id: true } }),
  ]);
  if (!property) throw new ValidationError("Choose a property.", "propertyId");
  if (d.unitId && !unit) throw new ValidationError("Choose a unit of this property.", "unitId");
  if (!category) throw new ValidationError("Choose a category.", "categoryId");
}

/** A file in the form becomes a "receipt" document on the expense. */
async function attachReceipt(ctx: StaffContext, expense: { id: string; propertyId: string }, up: Upload) {
  const sdb = scopedDb(ctx);
  const file = await saveUpload(sdb, ctx.companyId, up, { userId: ctx.userId });
  await sdb.document.create({
    data: { companyId: ctx.companyId, propertyId: expense.propertyId, expenseId: expense.id, fileId: file.id, type: "receipt", title: up.name, uploadedById: ctx.userId },
  });
}

const hasFile = (f: FormDataEntryValue | null | undefined) => !!f && typeof f !== "string" && f.size > 0;

export async function recordExpense(ctx: StaffContext, input: z.input<typeof expenseInput>, receipt?: FormDataEntryValue | null, ip?: string) {
  const d = expenseInput.parse(input);
  authorize(ctx, "expenses.create", { propertyId: d.propertyId });
  await checkPlace(ctx, d);
  const today = await companyToday(ctx.companyId);
  if (d.incurredOn > today) throw new ValidationError("The date can't be in the future. Use a recurring bill for planned costs.", "incurredOn");
  const up = hasFile(receipt) ? await readUpload(receipt!, "receipt") : null; // check the file before anything is saved
  const { amount, incurredOn, ...rest } = d;
  const e = await scopedDb(ctx).expense.create({
    data: { ...rest, companyId: ctx.companyId, amountCents: amount, incurredOn: toDb(incurredOn), createdById: ctx.userId },
    select: { id: true, propertyId: true },
  });
  if (up) await attachReceipt(ctx, e, up);
  await audit({ action: "expenses.create", actorId: ctx.userId, companyId: ctx.companyId, targetType: "expense", targetId: e.id, propertyId: e.propertyId, meta: { amountCents: amount, incurredOn, vendor: d.vendor, receipt: !!up }, ip });
  return e;
}

export const expenseEditInput = z
  .object({ unitId: where.unitId, categoryId: where.categoryId, vendor: opt(120), description: opt(300), notes: opt(1000), reference: opt(60) })
  .strict();

/** Change what an expense is filed under; amount, date and property stay. A file adds another receipt. */
export async function updateExpense(ctx: StaffContext, id: string, input: z.input<typeof expenseEditInput>, receipt?: FormDataEntryValue | null, ip?: string) {
  const d = expenseEditInput.parse(input);
  const sdb = scopedDb(ctx);
  const e = await sdb.expense.findFirst({ where: { id }, select: { id: true, propertyId: true, status: true } });
  if (!e) throw new NotFoundError();
  authorize(ctx, "expenses.update", { propertyId: e.propertyId });
  if (e.status === "voided") throw new ValidationError("A voided expense can't be changed.");
  await checkPlace(ctx, { ...d, propertyId: e.propertyId });
  const up = hasFile(receipt) ? await readUpload(receipt!, "receipt") : null;
  await sdb.expense.update({ where: { id }, data: d });
  if (up) await attachReceipt(ctx, e, up);
  await audit({ action: "expenses.update", actorId: ctx.userId, companyId: ctx.companyId, targetType: "expense", targetId: id, propertyId: e.propertyId, meta: { ...d, receipt: !!up }, ip });
}

export const voidExpenseInput = z.object({ reason: z.string().trim().min(1, "Enter a reason.").max(200) }).strict();

export async function voidExpense(ctx: StaffContext, id: string, input: z.input<typeof voidExpenseInput>, ip?: string) {
  const { reason } = voidExpenseInput.parse(input);
  const sdb = scopedDb(ctx);
  const e = await sdb.expense.findFirst({ where: { id }, select: { id: true, propertyId: true, status: true, amountCents: true } });
  if (!e) throw new NotFoundError();
  authorize(ctx, "expenses.void", { propertyId: e.propertyId });
  if (e.status === "voided") throw new ValidationError("This expense is already voided.");
  await sdb.expense.update({ where: { id }, data: { status: "voided", voidedAt: new Date(), voidedById: ctx.userId, voidReason: reason } });
  await audit({ action: "expenses.void", actorId: ctx.userId, companyId: ctx.companyId, targetType: "expense", targetId: id, propertyId: e.propertyId, meta: { reason, amountCents: e.amountCents }, ip });
}

// ───────────────────────── Expense list ─────────────────────────

export const expenseListParams = tableParams(["date", "amount", "vendor", "category", "property"] as const, "-date");

const listInclude = {
  property: { select: { id: true, name: true } },
  unit: { select: { id: true, name: true } },
  category: { select: { id: true, name: true, scheduleELine: true } },
  recurringExpense: { select: { id: true } },
  documents: { where: { deletedAt: null }, orderBy: { createdAt: "asc" }, select: { fileId: true, title: true } },
} satisfies Prisma.ExpenseInclude;

function toExpenseRow(e: Prisma.ExpenseGetPayload<{ include: typeof listInclude }>) {
  return {
    id: e.id,
    incurredOn: fromDb(e.incurredOn),
    property: e.property,
    unit: e.unit,
    category: e.category,
    vendor: e.vendor,
    description: e.description,
    notes: e.notes,
    reference: e.reference,
    amountCents: e.amountCents,
    status: e.status,
    voidReason: e.voidReason,
    recurring: !!e.recurringExpense,
    receipts: e.documents,
  };
}

export type ExpenseRow = ReturnType<typeof toExpenseRow>;

const csv = (v: string | undefined) => (v ? v.split(",").filter(Boolean) : []);

export async function expenseTable(ctx: StaffContext, raw: Record<string, string>) {
  authorize(ctx, "expenses.view");
  const p = expenseListParams.parse(raw);
  const today = await companyToday(ctx.companyId);
  const statuses = csv(raw.status).filter((s): s is ExpenseStatus => s === "active" || s === "voided");
  const categories = csv(raw.category);
  const propertyIds = csv(raw.properties).filter((id) => canProperty(ctx, id));
  const from = isISODate(raw.from ?? "") ? raw.from : null;
  const to = isISODate(raw.to ?? "") ? raw.to : null;
  const and: Prisma.ExpenseWhereInput[] = [];
  if (statuses.length) and.push({ status: { in: statuses } });
  if (categories.length) and.push({ categoryId: { in: categories } });
  if (propertyIds.length) and.push({ propertyId: { in: propertyIds } });
  if (raw.recurring === "1") and.push({ recurringExpenseId: { not: null } });
  if (from) and.push({ incurredOn: { gte: toDb(from) } });
  if (to) and.push({ incurredOn: { lte: toDb(to) } });
  if (p.search) {
    const s = { contains: p.search, mode: "insensitive" as const };
    and.push({ OR: [{ vendor: s }, { description: s }, { reference: s }, { notes: s }] });
  }
  const where: Prisma.ExpenseWhereInput = { AND: and };
  const dir = p.sort.desc ? "desc" : "asc";
  const orderBy = {
    date: [{ incurredOn: dir }, { createdAt: dir }],
    amount: [{ amountCents: dir }],
    vendor: [{ vendor: { sort: dir, nulls: "last" } }, { incurredOn: "desc" }],
    category: [{ category: { name: dir } }, { incurredOn: "desc" }],
    property: [{ property: { name: dir } }, { incurredOn: "desc" }],
  }[p.sort.col] as Prisma.ExpenseOrderByWithRelationInput[];
  const sdb = scopedDb(ctx);
  const active = { status: "active" as const };
  const [total, rows, shown, month, year, recurring] = await Promise.all([
    sdb.expense.count({ where }),
    sdb.expense.findMany({ where, orderBy, skip: (p.page - 1) * p.per_page, take: p.per_page, include: listInclude }),
    sdb.expense.aggregate({ where: { AND: [...and, active] }, _sum: { amountCents: true } }),
    sdb.expense.aggregate({ where: { ...active, incurredOn: { gte: toDb(`${today.slice(0, 7)}-01`) } }, _sum: { amountCents: true } }),
    sdb.expense.aggregate({ where: { ...active, incurredOn: { gte: toDb(`${today.slice(0, 4)}-01-01`) } }, _sum: { amountCents: true } }),
    sdb.recurringExpense.count({ where: { deletedAt: null, pausedAt: null, nextDueOn: { not: null } } }),
  ]);
  return {
    ...paginate(rows.map(toExpenseRow), total, p.page, p.per_page),
    sort: p.sort.raw,
    search: p.search,
    perPage: p.per_page,
    stats: {
      thisMonthCents: month._sum.amountCents ?? 0,
      yearToDateCents: year._sum.amountCents ?? 0,
      shownCents: shown._sum.amountCents ?? 0,
      activeRecurring: recurring,
    },
  };
}

/** Choices for the expense forms: properties (with units) the user can record for, and active categories. */
export async function expenseFormDeps(ctx: StaffContext) {
  const [categories, properties] = await Promise.all([
    expenseCategories(ctx),
    scopedDb(ctx).property.findMany({
      where: { deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true, units: { where: { deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } } },
    }),
  ]);
  return {
    today: await companyToday(ctx.companyId),
    categories: categories.map((c) => ({ id: c.id, name: c.name, scheduleELine: c.scheduleELine })),
    properties,
    can: {
      create: can(ctx, "expenses.create"),
      update: can(ctx, "expenses.update"),
      void: can(ctx, "expenses.void"),
    },
  };
}

export type ExpenseFormDeps = Awaited<ReturnType<typeof expenseFormDeps>>;

// ───────────────────────── Recurring bills ─────────────────────────

export const recurringInput = z
  .object({
    ...where,
    amount: dollars,
    vendor: opt(120),
    description: opt(300),
    everyCount: z.coerce.number().int().min(1, "Enter 1 to 24.").max(24, "Enter 1 to 24."),
    everyUnit: z.enum(RECURRENCE_UNITS),
    startDate: z.string().refine(isISODate, "Enter the first date."),
    endDate: z
      .string()
      .optional()
      .transform((v) => v || null)
      .refine((v) => v === null || isISODate(v), "Enter a valid date."),
  })
  .strict()
  .refine((v) => !v.endDate || v.endDate >= v.startDate, { message: "The end date must be after the first date.", path: ["endDate"] });

const schedule = (r: { startDate: Date; endDate: Date | null; everyCount: number; everyUnit: Schedule["everyUnit"] }): Schedule => ({
  startDate: fromDb(r.startDate),
  endDate: fromDb(r.endDate),
  everyCount: r.everyCount,
  everyUnit: r.everyUnit,
});

/**
 * Record every due date of one recurring bill up to `today`, once each (the
 * unique key on recurringExpenseId + date makes repeats harmless), then move
 * the schedule on. Runs under a row lock so two runners never overlap.
 */
async function generateFor(id: string, today: ISODate) {
  return db.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "RecurringExpense" WHERE id = ${id} FOR UPDATE`;
    if (!locked.length) return 0;
    const r = await tx.recurringExpense.findUniqueOrThrow({ where: { id } });
    if (r.deletedAt || r.pausedAt || !r.nextDueOn) return 0;
    const due = dueOccurrences(schedule(r), r.occurrences, today);
    if (!due.dates.length) return 0;
    const made = await tx.expense.createMany({
      data: due.dates.map((d) => ({
        companyId: r.companyId,
        propertyId: r.propertyId,
        unitId: r.unitId,
        categoryId: r.categoryId,
        recurringExpenseId: r.id,
        incurredOn: toDb(d),
        amountCents: r.amountCents,
        vendor: r.vendor,
        description: r.description,
      })),
      skipDuplicates: true,
    });
    await tx.recurringExpense.update({ where: { id }, data: { occurrences: due.nextIndex, nextDueOn: due.nextDate ? toDb(due.nextDate) : null } });
    if (made.count)
      await audit({ action: "expenses.recurring_recorded", companyId: r.companyId, targetType: "recurring_expense", targetId: r.id, propertyId: r.propertyId, meta: { dates: due.dates, created: made.count } }, tx);
    return made.count;
  });
}

/** Daily job: record due recurring bills for every company, using each company's own date. */
export async function generateRecurringExpenses(now = new Date()) {
  const companies = await db.company.findMany({ select: { id: true, timeZone: true } });
  let created = 0;
  let schedules = 0;
  for (const c of companies) {
    const today = todayIn(c.timeZone, now);
    const due = await db.recurringExpense.findMany({ where: { companyId: c.id, deletedAt: null, pausedAt: null, nextDueOn: { lte: toDb(today) } }, select: { id: true } });
    for (const r of due) {
      schedules++;
      created += await generateFor(r.id, today);
    }
  }
  return { created, schedules };
}

export async function createRecurring(ctx: StaffContext, input: z.input<typeof recurringInput>, ip?: string) {
  const d = recurringInput.parse(input);
  authorize(ctx, "expenses.create", { propertyId: d.propertyId });
  await checkPlace(ctx, d);
  const { amount, startDate, endDate, ...rest } = d;
  const r = await scopedDb(ctx).recurringExpense.create({
    data: { ...rest, companyId: ctx.companyId, amountCents: amount, startDate: toDb(startDate), endDate: endDate ? toDb(endDate) : null, nextDueOn: toDb(startDate), createdById: ctx.userId },
    select: { id: true, propertyId: true },
  });
  // A first date today or earlier is recorded right away.
  const created = await generateFor(r.id, await companyToday(ctx.companyId));
  await audit({ action: "recurring_expenses.create", actorId: ctx.userId, companyId: ctx.companyId, targetType: "recurring_expense", targetId: r.id, propertyId: r.propertyId, meta: { amountCents: amount, startDate, every: `${d.everyCount} ${d.everyUnit}`, recordedNow: created }, ip });
  return { id: r.id, recordedNow: created };
}

export const recurringEditInput = z
  .object({
    categoryId: where.categoryId,
    unitId: where.unitId,
    amount: dollars,
    vendor: opt(120),
    description: opt(300),
    endDate: z
      .string()
      .optional()
      .transform((v) => v || null)
      .refine((v) => v === null || isISODate(v), "Enter a valid date."),
  })
  .strict();

/** Changes apply to dates not recorded yet; recorded expenses stay as they were. */
export async function updateRecurring(ctx: StaffContext, id: string, input: z.input<typeof recurringEditInput>, ip?: string) {
  const d = recurringEditInput.parse(input);
  const sdb = scopedDb(ctx);
  const r = await sdb.recurringExpense.findFirst({ where: { id, deletedAt: null } });
  if (!r) throw new NotFoundError();
  authorize(ctx, "expenses.update", { propertyId: r.propertyId });
  await checkPlace(ctx, { ...d, propertyId: r.propertyId });
  if (d.endDate && d.endDate < fromDb(r.startDate)) throw new ValidationError("The end date must be after the first date.", "endDate");
  // The next unrecorded date under the new end date (a later end date revives a finished bill).
  const next = dueOccurrences({ ...schedule(r), endDate: d.endDate }, r.occurrences, "0000-01-01").nextDate;
  const { amount, endDate, ...rest } = d;
  await sdb.recurringExpense.update({
    where: { id },
    data: { ...rest, amountCents: amount, endDate: endDate ? toDb(endDate) : null, nextDueOn: next ? toDb(next) : null },
  });
  if (next) await generateFor(id, await companyToday(ctx.companyId));
  await audit({ action: "recurring_expenses.update", actorId: ctx.userId, companyId: ctx.companyId, targetType: "recurring_expense", targetId: id, propertyId: r.propertyId, meta: { ...d, amountCents: amount }, ip });
}

export const recurringStateInput = z.object({ action: z.enum(["pause", "resume", "end"]) }).strict();

/**
 * Pause stops new dates; resume carries on from today, skipping dates missed
 * while paused; end stops the schedule for good (recorded expenses stay).
 */
export async function setRecurringState(ctx: StaffContext, id: string, input: z.input<typeof recurringStateInput>, ip?: string) {
  const { action } = recurringStateInput.parse(input);
  const sdb = scopedDb(ctx);
  const r = await sdb.recurringExpense.findFirst({ where: { id, deletedAt: null } });
  if (!r) throw new NotFoundError();
  authorize(ctx, "expenses.update", { propertyId: r.propertyId });
  const today = await companyToday(ctx.companyId);
  if (action === "pause") {
    if (r.pausedAt) throw new ValidationError("This bill is already paused.");
    await sdb.recurringExpense.update({ where: { id }, data: { pausedAt: new Date() } });
  } else if (action === "resume") {
    if (!r.pausedAt) throw new ValidationError("This bill isn't paused.");
    const s = schedule(r);
    const k = Math.max(r.occurrences, indexOnOrAfter(s, today));
    const next = dueOccurrences(s, k, "0000-01-01").nextDate;
    await sdb.recurringExpense.update({ where: { id }, data: { pausedAt: null, occurrences: k, nextDueOn: next ? toDb(next) : null } });
    await generateFor(id, today);
  } else {
    await sdb.recurringExpense.update({ where: { id }, data: { deletedAt: new Date(), nextDueOn: null } });
  }
  await audit({ action: `recurring_expenses.${action}`, actorId: ctx.userId, companyId: ctx.companyId, targetType: "recurring_expense", targetId: id, propertyId: r.propertyId, ip });
}

export const recurringListParams = tableParams(["next", "amount", "vendor", "property"] as const, "next");

export async function recurringTable(ctx: StaffContext, raw: Record<string, string>) {
  authorize(ctx, "expenses.view");
  const p = recurringListParams.parse(raw);
  const state = csv(raw.state);
  const and: Prisma.RecurringExpenseWhereInput[] = [{ deletedAt: null }];
  const ors: Prisma.RecurringExpenseWhereInput[] = [];
  if (state.includes("active")) ors.push({ pausedAt: null, nextDueOn: { not: null } });
  if (state.includes("paused")) ors.push({ pausedAt: { not: null } });
  if (state.includes("finished")) ors.push({ pausedAt: null, nextDueOn: null });
  if (ors.length) and.push({ OR: ors });
  const propertyIds = csv(raw.properties).filter((id) => canProperty(ctx, id));
  if (propertyIds.length) and.push({ propertyId: { in: propertyIds } });
  if (p.search) {
    const s = { contains: p.search, mode: "insensitive" as const };
    and.push({ OR: [{ vendor: s }, { description: s }] });
  }
  const whereR: Prisma.RecurringExpenseWhereInput = { AND: and };
  const dir = p.sort.desc ? "desc" : "asc";
  const orderBy = {
    next: [{ nextDueOn: { sort: dir, nulls: "last" } }],
    amount: [{ amountCents: dir }],
    vendor: [{ vendor: { sort: dir, nulls: "last" } }],
    property: [{ property: { name: dir } }],
  }[p.sort.col] as Prisma.RecurringExpenseOrderByWithRelationInput[];
  const sdb = scopedDb(ctx);
  const [total, rows] = await Promise.all([
    sdb.recurringExpense.count({ where: whereR }),
    sdb.recurringExpense.findMany({
      where: whereR,
      orderBy,
      skip: (p.page - 1) * p.per_page,
      take: p.per_page,
      include: { property: { select: { id: true, name: true } }, unit: { select: { id: true, name: true } }, category: { select: { id: true, name: true } } },
    }),
  ]);
  const data = rows.map((r) => ({
    id: r.id,
    property: r.property,
    unit: r.unit,
    category: r.category,
    vendor: r.vendor,
    description: r.description,
    amountCents: r.amountCents,
    everyCount: r.everyCount,
    everyUnit: r.everyUnit,
    startDate: fromDb(r.startDate),
    endDate: fromDb(r.endDate),
    nextDueOn: fromDb(r.nextDueOn),
    recorded: r.occurrences,
    state: r.pausedAt ? ("paused" as const) : r.nextDueOn ? ("active" as const) : ("finished" as const),
  }));
  return { ...paginate(data, total, p.page, p.per_page), sort: p.sort.raw, search: p.search, perPage: p.per_page };
}

export type RecurringRow = Awaited<ReturnType<typeof recurringTable>>["data"][number];
