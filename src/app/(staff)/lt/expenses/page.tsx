import type { Metadata } from "next";
import { CalendarDays, CalendarRange, Filter, Repeat } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { formatCents } from "@/lib/money";
import { flatParams } from "@/server/table";
import { expenseTable } from "@/server/lt/expenses";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { Heading } from "@/components/shared/heading";
import { StatCards } from "@/components/shared/stat-cards";
import { WorkspaceTabs } from "@/components/shared/entity-workspace-layout";
import { ExpenseHeaderActions, ExpensesTable } from "@/components/lt/expenses-table";
import { EXPENSE_STATUS_FILTER } from "@/components/lt/lease-format";
import { EXPENSE_TABS, expensePageDeps } from "./shared";

export const metadata: Metadata = { title: "Expenses" };

// Adapted from OpenKOS (Apache-2.0): expenses index.
export default async function ExpensesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "expenses.view")) return <NoAccess />;
  const raw = flatParams(await searchParams);
  const [{ data, sort, search, stats, ...info }, { deps, categories, propertyFilter }] = await Promise.all([expenseTable(ctx, raw), expensePageDeps(ctx)]);
  const filtered = Object.keys(raw).some((k) => ["status", "category", "properties", "search", "recurring", "from", "to"].includes(k) && raw[k]);
  return (
    <>
      <ModuleHeader crumbs={[{ title: "Expenses", href: "/lt/expenses" }]} />
      <div className="workspace-enter flex h-full flex-1 flex-col gap-4 overflow-x-auto rounded-xl p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <Heading title="Expenses" description="Money spent on your properties" />
          <ExpenseHeaderActions deps={deps} categories={categories} view="expenses" />
        </div>
        <StatCards
          stats={[
            { label: "This Month", value: formatCents(stats.thisMonthCents), icon: CalendarDays },
            { label: "Year to Date", value: formatCents(stats.yearToDateCents), icon: CalendarRange },
            { label: filtered ? "Matching Filters" : "All Recorded", value: formatCents(stats.shownCents), icon: Filter, hint: "Voided expenses not counted" },
            { label: "Recurring Bills", value: String(stats.activeRecurring), icon: Repeat, hint: "Active schedules" },
          ]}
        />
        <WorkspaceTabs tabs={EXPENSE_TABS} active="expenses" />
        <ExpensesTable
          rows={data}
          info={info}
          params={{ ...raw, sort, search, per_page: String(info.perPage), page: String(info.page) }}
          deps={deps}
          filters={[
            EXPENSE_STATUS_FILTER,
            { key: "category", label: "Categories", options: deps.categories.map((c) => ({ value: c.id, label: c.name })) },
            ...propertyFilter,
          ]}
          emptyMessage="No expenses yet. Record repairs, insurance, taxes and other costs here."
        />
      </div>
    </>
  );
}
