import type { Metadata } from "next";
import Link from "next/link";
import { requireTenant } from "@/lib/auth/tenant-session";
import { companyToday } from "@/server/company";
import { formatISODate, formatRange } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { PAYMENT_METHOD_LABELS } from "@/lib/payments/allocate";
import { payableLeases, portalInvoices, portalPayments } from "@/server/portal/data";
import { StatusBadge } from "@/components/shared/status-badge";
import { ReportPaymentButton } from "@/components/portal/sheets";

export const metadata: Metadata = { title: "Billing" };

const th = "px-3 py-2 text-left text-xs font-medium text-muted-foreground";
const td = "px-3 py-2.5 text-sm";

// Adapted from OpenKOS (Apache-2.0): tenant portal billing (invoice and payment history).
export default async function PortalBillingPage() {
  const t = await requireTenant();
  const [invoices, payments, payable, today] = await Promise.all([portalInvoices(t), portalPayments(t), payableLeases(t), companyToday(t.companyId)]);
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Billing</h1>
          <p className="text-sm text-muted-foreground">Your rent invoices and the payments we&apos;ve received.</p>
        </div>
        <ReportPaymentButton leases={payable} today={today} />
      </div>

      <section className="rounded-xl border bg-card shadow-2xs" aria-labelledby="inv-h">
        <h2 id="inv-h" className="border-b px-3 py-3 text-sm font-semibold">Invoices</h2>
        {invoices.length ? (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b">
                <tr>
                  <th className={th}>Invoice</th>
                  <th className={`${th} hidden sm:table-cell`}>Period</th>
                  <th className={`${th} max-sm:hidden`}>Due</th>
                  <th className={`${th} text-right`}>Balance</th>
                  <th className={th}>Status</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {invoices.map((i) => (
                  <tr key={i.id} className="relative hover:bg-accent/40">
                    <td className={td}>
                      <Link href={`/portal/billing/invoices/${i.id}`} className="font-mono text-xs font-medium whitespace-nowrap underline-offset-4 after:absolute after:inset-0 hover:underline">
                        {i.number}
                      </Link>
                      <span className="mt-0.5 block text-xs whitespace-nowrap text-muted-foreground tabular-nums sm:hidden">Due {formatISODate(i.dueDate)}</span>
                    </td>
                    <td className={`${td} hidden text-muted-foreground sm:table-cell`}>{i.periodStart && i.periodEnd ? formatRange(i.periodStart, i.periodEnd) : "One-off charge"}</td>
                    <td className={`${td} whitespace-nowrap tabular-nums max-sm:hidden`}>{formatISODate(i.dueDate)}</td>
                    <td className={`${td} text-right tabular-nums`}>{formatCents(i.balanceCents)}</td>
                    <td className={td}>
                      <StatusBadge domain="invoice" value={i.state} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="px-3 py-6 text-sm text-muted-foreground">No invoices yet.</p>
        )}
      </section>

      <section className="rounded-xl border bg-card shadow-2xs" aria-labelledby="pay-h">
        <h2 id="pay-h" className="border-b px-3 py-3 text-sm font-semibold">Payments</h2>
        {payments.length ? (
          <ul className="divide-y">
            {payments.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm font-medium tabular-nums">
                    {formatCents(p.amountCents)} <span className="font-normal text-muted-foreground">· {PAYMENT_METHOD_LABELS[p.method]}</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatISODate(p.receivedOn)} · {p.number}
                    {p.invoices.length ? ` · for ${p.invoices.join(", ")}` : ""}
                  </p>
                  {p.status === "rejected" && p.rejectReason && <p className="text-xs text-red-600 dark:text-red-400">Not accepted: {p.rejectReason}</p>}
                </div>
                <StatusBadge domain="payment" value={p.status} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-3 py-6 text-sm text-muted-foreground">No payments yet.</p>
        )}
      </section>
    </>
  );
}
