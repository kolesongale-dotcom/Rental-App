import "server-only";
import type { StaffContext } from "@/lib/permissions/context";
import { can } from "@/lib/permissions/authorize";
import { expenseCategories, expenseFormDeps } from "@/server/lt/expenses";
import { switcherProperties } from "@/server/portfolio";

export const EXPENSE_TABS = [
  { key: "expenses", label: "Expenses", href: "/lt/expenses" },
  { key: "recurring", label: "Recurring Bills", href: "/lt/expenses/recurring" },
];

/** What both expense pages need for their forms and filters. */
export async function expensePageDeps(ctx: StaffContext) {
  const [deps, categories, properties] = await Promise.all([
    expenseFormDeps(ctx),
    can(ctx, "expenses.update") ? expenseCategories(ctx, { activeOnly: false }) : Promise.resolve([]),
    switcherProperties(ctx),
  ]);
  const propertyFilter = properties.length > 1 ? [{ key: "properties", label: "Properties", options: properties.map((p) => ({ value: p.id, label: p.name })) }] : [];
  return { deps, categories, propertyFilter };
}
