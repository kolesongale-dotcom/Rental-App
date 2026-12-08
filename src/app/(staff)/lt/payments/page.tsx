import type { Metadata } from "next";
import { Banknote, Hourglass } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { formatCents } from "@/lib/money";
import { flatParams } from "@/server/table";
import { paymentTable } from "@/server/lt/payments";
import { getReminderSettings } from "@/server/lt/reminders";
import { getLateFeeSettings } from "@/server/lt/late-fees";
import { LateFeeSettingsButton } from "@/components/lt/late-fee-forms";
import { switcherProperties } from "@/server/portfolio";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { Heading } from "@/components/shared/heading";
import { StatCards } from "@/components/shared/stat-cards";
import { PaymentsTable } from "@/components/lt/payments-table";
import { PAYMENT_METHOD_FILTER, PAYMENT_RECORD_STATUS_FILTER } from "@/components/lt/lease-format";
import { ReminderSettingsButton } from "./reminder-settings-button";

export const metadata: Metadata = { title: "Payments" };

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** Every payment received (OpenKOS shows them per invoice; this is the company-wide ledger). */
export default async function PaymentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "payments.view")) return <NoAccess />;
  const raw = flatParams(await searchParams);
  const [{ data, sort, search, stats, ...info }, properties, reminders] = await Promise.all([
    paymentTable(ctx, raw),
    switcherProperties(ctx),
    can(ctx, "settings.manage") ? getReminderSettings(ctx) : Promise.resolve(null),
  ]);
  const lateFees = can(ctx, "settings.manage") ? await getLateFeeSettings(ctx) : null;
  return (
    <>
      <ModuleHeader crumbs={[{ title: "Payments", href: "/lt/payments" }]} />
      <div className="workspace-enter flex h-full flex-1 flex-col gap-4 overflow-x-auto rounded-xl p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <Heading title="Payments" description="Money received from tenants" />
          <div className="flex flex-wrap gap-2">
            {lateFees && <LateFeeSettingsButton settings={lateFees} />}
            {reminders && <ReminderSettingsButton settings={reminders} />}
          </div>
        </div>
        <StatCards
          stats={[
            { label: "Collected This Month", value: formatCents(stats.collectedThisMonthCents), icon: Banknote, hint: plural(stats.paymentsThisMonth, "payment") },
            {
              label: "Awaiting Review",
              value: formatCents(stats.pendingCents),
              icon: Hourglass,
              tone: stats.pendingCount > 0 ? "warning" : "default",
              hint: stats.pendingCount ? `${plural(stats.pendingCount, "payment")} reported by tenants` : "Nothing to review",
            },
          ]}
        />
        <PaymentsTable
          rows={data}
          info={info}
          params={{ ...raw, sort, search, per_page: String(info.perPage), page: String(info.page) }}
          filters={[
            PAYMENT_RECORD_STATUS_FILTER,
            PAYMENT_METHOD_FILTER,
            ...(properties.length > 1 ? [{ key: "properties", label: "Properties", options: properties.map((p) => ({ value: p.id, label: p.name })) }] : []),
          ]}
          emptyMessage="No payments recorded yet. Use Record Payment on a lease or an invoice."
        />
      </div>
    </>
  );
}
