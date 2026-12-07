import type { Metadata } from "next";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { flatParams } from "@/server/table";
import { recurringTable } from "@/server/lt/expenses";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { Heading } from "@/components/shared/heading";
import { WorkspaceTabs } from "@/components/shared/entity-workspace-layout";
import { ExpenseHeaderActions, RecurringTable } from "@/components/lt/expenses-table";
import { RECURRING_STATE_FILTER } from "@/components/lt/lease-format";
import { EXPENSE_TABS, expensePageDeps } from "../shared";

export const metadata: Metadata = { title: "Recurring bills" };

// Adapted from OpenKOS (Apache-2.0): recurring expenses page.
export default async function RecurringBillsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "expenses.view")) return <NoAccess />;
  const raw = flatParams(await searchParams);
  const [{ data, sort, search, ...info }, { deps, categories, propertyFilter }] = await Promise.all([recurringTable(ctx, raw), expensePageDeps(ctx)]);
  return (
    <>
      <ModuleHeader crumbs={[{ title: "Expenses", href: "/lt/expenses" }, { title: "Recurring Bills" }]} />
      <div className="workspace-enter flex h-full flex-1 flex-col gap-4 overflow-x-auto rounded-xl p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <Heading title="Expenses" description="Bills that repeat are recorded as expenses on each due date" />
          <ExpenseHeaderActions deps={deps} categories={categories} view="recurring" />
        </div>
        <WorkspaceTabs tabs={EXPENSE_TABS} active="recurring" />
        <RecurringTable rows={data} info={info} params={{ ...raw, sort, search, per_page: String(info.perPage), page: String(info.page) }} deps={deps} filters={[RECURRING_STATE_FILTER, ...propertyFilter]} />
      </div>
    </>
  );
}
