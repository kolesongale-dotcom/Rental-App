import "server-only";
import ExcelJS from "exceljs";
import { z } from "zod";
import { can, canProperty } from "@/lib/permissions/authorize";
import type { StaffContext } from "@/lib/permissions/context";
import { ForbiddenError } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import { db } from "@/lib/db";
import { fromDb, toDb } from "@/lib/dates";
import { companyToday } from "../company";

/**
 * 12-month income statement in the owner's workbook layout (D-070), cash basis:
 * - Long-term: confirmed tenant payments by day received, split by what each paid invoice
 *   was for (rent, late fees, other charges); money not yet applied to an invoice counts as rent.
 * - Short-term: stay payments by day received, split in proportion to the stay's lodging,
 *   guest fees and taxes. Taxes collected are a memo line, not income.
 * - Kept security deposits (long-term settlements, short-term deposits) when settled.
 * - Operating expenses from the app's expense categories, if any are recorded (optional:
 *   the owner may keep expenses elsewhere).
 */
export const statementParams = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  property: z.string().optional(),
});

type Months = number[]; // 12 values in cents
const zeros = (): Months => Array(12).fill(0);
const monthOf = (d: Date) => Number(fromDb(d).slice(5, 7)) - 1;

/** Split `amount` over weighted buckets, keeping whole cents and the exact total. */
function split(amount: number, weights: Record<string, number>): Record<string, number> {
  const keys = Object.keys(weights).filter((k) => weights[k] > 0);
  const total = keys.reduce((n, k) => n + weights[k], 0);
  const out: Record<string, number> = Object.fromEntries(Object.keys(weights).map((k) => [k, 0]));
  if (!total) return out;
  let left = amount;
  keys.forEach((k, i) => {
    const part = i === keys.length - 1 ? left : Math.round((amount * weights[k]) / total);
    out[k] = part;
    left -= part;
  });
  return out;
}

export async function incomeStatementData(ctx: StaffContext, raw: Record<string, string>) {
  if (!can(ctx, "lt.reports.view") && !can(ctx, "st.reports.view")) throw new ForbiddenError();
  const p = statementParams.parse(raw);
  const today = await companyToday(ctx.companyId);
  const year = p.year ?? Number(today.slice(0, 4));
  const propertyId = p.property && canProperty(ctx, p.property) ? p.property : null;
  const prop = propertyId ? { propertyId } : {};
  const inYear = { gte: toDb(`${year}-01-01`), lte: toDb(`${year}-12-31`) };
  const sdb = scopedDb(ctx);
  const showLt = can(ctx, "lt.reports.view") && can(ctx, "payments.view");
  const showSt = can(ctx, "st.reports.view") && can(ctx, "st.payments.view");
  const showExpenses = can(ctx, "expenses.view");

  const [company, property, payments, stayPayments, ltKept, stKept, categories, expenses] = await Promise.all([
    db.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select: { name: true, legalName: true } }),
    propertyId ? sdb.property.findFirst({ where: { id: propertyId }, select: { name: true } }) : null,
    showLt
      ? sdb.payment.findMany({
          where: { ...prop, status: "confirmed", receivedOn: inYear },
          select: {
            receivedOn: true,
            amountCents: true,
            allocations: { select: { amountCents: true, invoice: { select: { kind: true, lines: { select: { kind: true, amountCents: true } }, adjustments: { select: { amountCents: true, reason: true } } } } } },
          },
        })
      : [],
    showSt
      ? sdb.stayPayment.findMany({
          where: { ...prop, status: "received", receivedOn: inYear },
          select: { receivedOn: true, amountCents: true, reservation: { select: { lodgingCents: true, feeCents: true, taxCents: true, totalCents: true } } },
        })
      : [],
    showLt ? sdb.depositSettlement.findMany({ where: { status: "settled", settledOn: inYear, lease: prop }, select: { settledOn: true, heldCents: true, refundCents: true } }) : [],
    showSt ? sdb.securityDeposit.findMany({ where: { ...prop, status: { in: ["partially_kept", "kept"] }, settledOn: inYear }, select: { settledOn: true, keptCents: true } }) : [],
    sdb.expenseCategory.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
    showExpenses ? sdb.expense.findMany({ where: { ...prop, status: "active", incurredOn: inYear }, select: { incurredOn: true, amountCents: true, categoryId: true } }) : [],
  ]);

  const rent = zeros(), late = zeros(), other = zeros(), lodging = zeros(), fees = zeros(), taxes = zeros(), kept = zeros();
  for (const pay of payments) {
    const m = monthOf(pay.receivedOn);
    let applied = 0;
    for (const a of pay.allocations) {
      applied += a.amountCents;
      const inv = a.invoice;
      const w = { rent: 0, late: 0, other: 0 };
      for (const l of inv.lines) {
        if (l.kind === "late_fee") w.late += l.amountCents;
        else if (l.kind === "rent" || inv.kind === "rent") w.rent += l.amountCents;
        else w.other += l.amountCents;
      }
      for (const adj of inv.adjustments) {
        if (adj.amountCents <= 0) continue; // credits lower what was paid; the split follows the charges
        if (/late/i.test(adj.reason)) w.late += adj.amountCents;
        else w.other += adj.amountCents;
      }
      if (!w.rent && !w.late && !w.other) w.rent = 1;
      const s = split(a.amountCents, w);
      rent[m] += s.rent;
      late[m] += s.late;
      other[m] += s.other;
    }
    rent[m] += pay.amountCents - applied; // not yet applied to an invoice
  }
  for (const sp of stayPayments) {
    const m = monthOf(sp.receivedOn);
    const r = sp.reservation;
    const s = split(sp.amountCents, { lodging: r.lodgingCents, fees: r.feeCents, taxes: r.taxCents });
    lodging[m] += s.lodging;
    fees[m] += s.fees;
    taxes[m] += s.taxes;
  }
  for (const k of ltKept) kept[monthOf(k.settledOn)] += k.heldCents - k.refundCents;
  for (const k of stKept) if (k.settledOn) kept[monthOf(k.settledOn)] += k.keptCents;

  const byCategory = new Map(categories.map((c) => [c.id, zeros()]));
  for (const e of expenses) byCategory.get(e.categoryId)?.splice(monthOf(e.incurredOn), 1, byCategory.get(e.categoryId)![monthOf(e.incurredOn)] - e.amountCents);

  const currentMonth = Number(today.slice(0, 4)) > year ? 12 : Number(today.slice(0, 4)) < year ? 0 : Number(today.slice(5, 7)) - 1;
  return {
    year,
    name: [company.legalName || company.name, property?.name].filter(Boolean).join(" · "),
    closedMonths: currentMonth, // months before this index are "Actual", the rest "Open"
    revenue: { rent, late, other, lodging, fees, kept },
    taxes,
    expenses: categories.map((c, i) => ({ code: `${6100 + i * 100}-0000`, name: c.name, months: byCategory.get(c.id)! })),
    sections: { lt: showLt, st: showSt, expenses: showExpenses },
  };
}
export type IncomeStatementData = Awaited<ReturnType<typeof incomeStatementData>>;

// ───────────────────────── Workbook ─────────────────────────

const FONT = "Arial";
const NUM = "#,##0;\\-#,##0;0";
const PCT = '0.0%;\\-0.0%;""';
const BAND = "FFEDEAE4";
const MONTH_COLS = Array.from({ length: 12 }, (_, i) => String.fromCharCode(67 + i)); // C..N
const thin = { style: "thin" as const };

export async function incomeStatementXlsx(d: IncomeStatementData) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Rentals";
  const ws = wb.addWorksheet("Income Statement", { views: [{ state: "frozen", xSplit: 2, ySplit: 7, showGridLines: false }] });
  ws.columns = [{ width: 11 }, { width: 30 }, ...MONTH_COLS.map(() => ({ width: 10.5 })), { width: 11.5 }, { width: 9 }];
  const font = (c: ExcelJS.Cell, extra: Partial<ExcelJS.Font> = {}) => (c.font = { name: FONT, size: 9, ...extra });

  // Title block (rows 1–4, merged across A:P).
  const title = (row: number, text: string, f: Partial<ExcelJS.Font>) => {
    ws.mergeCells(`A${row}:P${row}`);
    const c = ws.getCell(`A${row}`);
    c.value = text;
    c.alignment = { horizontal: "center" };
    font(c, f);
  };
  title(1, "Amounts in USD", { size: 8, italic: true });
  title(2, d.name, {});
  title(3, "12 Month Income Statement — Actual", { size: 13, bold: true });
  title(4, `Period = Jan ${d.year} – Dec ${d.year}`, {});
  ws.getRow(3).height = 16.5;
  for (let col = 1; col <= 16; col++) ws.getCell(4, col).border = { top: thin, bottom: thin };

  // Column heads (rows 6–7).
  for (let col = 1; col <= 16; col++) {
    for (const row of [6, 7]) {
      const c = ws.getCell(row, col);
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BAND } };
      font(c, { bold: true });
      c.alignment = { horizontal: col <= 2 ? "left" : "center" };
      if (row === 7) c.border = { bottom: thin };
    }
  }
  ws.getCell("A7").value = "Account";
  ws.getCell("B7").value = "Account Name";
  MONTH_COLS.forEach((col, i) => {
    ws.getCell(`${col}6`).value = i < d.closedMonths ? "Actual" : "Open";
    const c = ws.getCell(`${col}7`);
    c.value = new Date(Date.UTC(d.year, i, 1));
    c.numFmt = "mmm\\ yyyy";
  });
  ws.getCell("O6").value = "Total";
  ws.getCell("O7").value = "Actual";
  ws.getCell("P6").value = "% of";
  ws.getCell("P7").value = "Revenue";

  let row = 9;
  const COLS = [...MONTH_COLS, "O"];
  const vals: Record<number, number[]> = {}; // numeric rows → 12 months + total, in dollars
  const subtotalRows = new Set<number>();
  const pctRows: number[] = [];

  const label = (r: number, code: string | null, name: string, f: Partial<ExcelJS.Font> = {}, indent = 0) => {
    if (code) font(Object.assign(ws.getCell(`A${r}`), { value: code }), f);
    const b = ws.getCell(`B${r}`);
    b.value = name;
    b.alignment = { horizontal: "left", indent };
    font(b, f);
  };
  const numbers = (r: number, cells: (j: number) => ExcelJS.CellValue, v: number[], f: Partial<ExcelJS.Font>, border?: Partial<ExcelJS.Borders>) => {
    COLS.forEach((col, j) => {
      const c = ws.getCell(`${col}${r}`);
      c.value = cells(j);
      c.numFmt = NUM;
      font(c, f);
      if (border) c.border = border;
    });
    vals[r] = v;
  };
  const section = (name: string) => {
    font(Object.assign(ws.getCell(`A${row}`), { value: name }), { bold: true });
    row += 1;
  };
  const parent = (code: string, name: string) => {
    label(row, code, name);
    return row++;
  };
  const line = (code: string, name: string, months: Months, opts: { indent?: boolean; italic?: boolean; noPct?: boolean } = {}) => {
    const r = row++;
    const f = { italic: opts.italic };
    label(r, code, name, f, opts.indent ? 2 : 0);
    const v = [...months.map((c) => c / 100), months.reduce((n, c) => n + c, 0) / 100];
    numbers(r, (j) => (j < 12 ? v[j] : { formula: `SUM(C${r}:N${r})`, result: v[12] }), v, f);
    if (!opts.noPct) pctRows.push(r);
    return r;
  };
  /** SUBTOTAL(9, range): Excel skips nested SUBTOTALs, so the cached value adds plain lines only. */
  const total = (name: string, from: number, to: number, bold = false) => {
    const r = row++;
    label(r, null, name, { bold });
    const leaves = Object.keys(vals).map(Number).filter((x) => x >= from && x <= to && !subtotalRows.has(x));
    const v = COLS.map((_, j) => leaves.reduce((n, x) => n + vals[x][j], 0));
    numbers(r, (j) => ({ formula: `SUBTOTAL(9,${COLS[j]}${from}:${COLS[j]}${to})`, result: v[j] }), v, { bold }, { top: thin });
    subtotalRows.add(r);
    pctRows.push(r);
    return r;
  };
  const combine = (name: string, rows: number[], band = false) => {
    const r = row++;
    label(r, null, name, { bold: true });
    const v = COLS.map((_, j) => rows.reduce((n, x) => n + vals[x][j], 0));
    numbers(r, (j) => ({ formula: rows.map((x) => `${COLS[j]}${x}`).join("+"), result: v[j] }), v, { bold: true }, band ? { top: thin, bottom: { style: "double" } } : { top: thin });
    subtotalRows.add(r);
    if (band) for (let col = 1; col <= 16; col++) ws.getCell(r, col).fill = { type: "pattern", pattern: "solid", fgColor: { argb: BAND } };
    pctRows.push(r);
    return r;
  };

  // REVENUE
  section("REVENUE");
  const revStart = row;
  if (d.sections.lt) {
    line("4100-0000", "Long-Term Rent", d.revenue.rent);
    line("4200-0000", "Late Fees", d.revenue.late);
    line("4300-0000", "Other Tenant Charges", d.revenue.other);
  }
  if (d.sections.st) {
    const p = parent("4400-0000", "Short-Term Rentals");
    line("4400-0100", "Lodging", d.revenue.lodging, { indent: true });
    line("4400-0200", "Guest Fees", d.revenue.fees, { indent: true });
    total("Total Short-Term Rentals", p, row - 1);
  }
  line("4600-0000", "Kept Security Deposits", d.revenue.kept);
  const revTotal = total("Total Revenue", revStart, row - 1, true);
  row += 1;

  // OPERATING EXPENSES (optional: recorded in the app, or zero)
  section("OPERATING EXPENSES");
  const opStart = row;
  if (d.expenses.length) for (const e of d.expenses) line(e.code, e.name, e.months);
  else line("6900-0000", "Expenses (tracked outside the app)", zeros());
  const opTotal = total("Total Operating Expenses", opStart, row - 1, true);
  row += 1;
  const opIncome = combine("OPERATING INCOME", [revTotal, opTotal]);
  row += 1;

  // OTHER INCOME & EXPENSE
  section("OTHER INCOME & EXPENSE");
  const otherStart = row;
  line("8100-0000", "Other Income", zeros());
  const otherTotal = total("Total Other Income & Expense", otherStart, row - 1, true);
  row += 1;
  const net = combine("NET INCOME", [opIncome, otherTotal], true);
  ws.getRow(net).height = 15;

  if (d.sections.st) {
    row += 1;
    line("2300-0000", "Memo: lodging taxes collected (not income)", d.taxes, { italic: true, noPct: true });
  }

  // % of revenue
  const rev = vals[revTotal][12];
  for (const r of pctRows) {
    const c = ws.getCell(`P${r}`);
    c.value = { formula: `IF($O$${revTotal}=0,"",O${r}/$O$${revTotal})`, result: rev ? vals[r][12] / rev : "" };
    c.numFmt = PCT;
    font(c, { bold: !!ws.getCell(`B${r}`).font?.bold });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
