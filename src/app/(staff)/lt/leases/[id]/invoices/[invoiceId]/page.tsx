import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { orNotFound } from "@/lib/page-guard";
import { formatISODate, formatRange } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { getInvoice } from "@/server/lt/invoices";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { EntityWorkspaceLayout } from "@/components/shared/entity-workspace-layout";
import { StatusBadge } from "@/components/shared/status-badge";
import { formatDateTime } from "@/components/shared/format";
import { InvoiceActions } from "./invoice-actions";

export const metadata: Metadata = { title: "Invoice" };

const KIND: Record<string, string> = { rent: "Rent", late_fee: "Late fee", fee: "Fee", other: "Other" };

// Adapted from OpenKOS (Apache-2.0): invoice-detail. Payments are added in the next slice.
export default async function InvoicePage({ params }: { params: Promise<{ id: string; invoiceId: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "invoices.view")) return <NoAccess />;
  const { id, invoiceId } = await params;
  const inv = await orNotFound(getInvoice(ctx, invoiceId));
  if (inv.lease.id !== id) notFound();
  const leaseHref = `/lt/leases/${inv.lease.id}`;
  return (
    <>
      <ModuleHeader
        crumbs={[
          { title: "Leases", href: "/lt/leases" },
          { title: inv.lease.reference, href: leaseHref },
          { title: "Invoices", href: `${leaseHref}/invoices` },
          { title: inv.number },
        ]}
      />
      <EntityWorkspaceLayout
        title={`Invoice ${inv.number}`}
        subtitle={`${inv.tenant?.name ?? ""} · ${inv.property.name}, ${inv.unit.name}`}
        backHref={`${leaseHref}/invoices`}
        backLabel={`Back to ${inv.lease.reference}`}
        badges={<StatusBadge domain="invoice" value={inv.displayStatus} />}
        actions={<InvoiceActions invoice={inv} can={{ adjust: can(ctx, "invoices.adjust"), void: can(ctx, "invoices.void") }} />}
      >
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
            <header className="grid gap-4 border-b p-4 text-sm sm:grid-cols-3">
              <div>
                <p className="text-xs text-muted-foreground">Billed to</p>
                <p className="font-medium">
                  {inv.tenant ? (
                    <Link href={`/lt/tenants/${inv.tenant.id}`} className="hover:underline">
                      {inv.tenant.name}
                    </Link>
                  ) : (
                    "—"
                  )}
                </p>
                <p className="text-muted-foreground">
                  {inv.property.name}, {inv.unit.name}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{inv.periodStart ? "Period" : "Type"}</p>
                <p className="font-medium">{inv.periodStart && inv.periodEnd ? formatRange(inv.periodStart, inv.periodEnd) : "One-off charge"}</p>
              </div>
              <div className="sm:text-right">
                <p className="text-xs text-muted-foreground">Issued / Due</p>
                <p className="font-medium tabular-nums">
                  {formatISODate(inv.issueDate)} / {formatISODate(inv.dueDate)}
                </p>
              </div>
            </header>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/50 text-left text-muted-foreground">
                  <th className="px-4 py-2.5 font-medium">Description</th>
                  <th className="hidden px-4 py-2.5 font-medium sm:table-cell">Type</th>
                  <th className="px-4 py-2.5 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody>
                {inv.lines.map((l) => (
                  <tr key={l.id} className="border-b">
                    <td className="px-4 py-2.5">{l.description}</td>
                    <td className="hidden px-4 py-2.5 text-muted-foreground sm:table-cell">{KIND[l.kind] ?? l.kind}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{formatCents(l.amountCents)}</td>
                  </tr>
                ))}
                {inv.adjustments.map((a) => (
                  <tr key={a.id} className="border-b">
                    <td className="px-4 py-2.5">
                      {a.reason}
                      <span className="block text-xs text-muted-foreground">
                        {a.amountCents < 0 ? "Credit" : "Charge"} added {formatDateTime(a.createdAt)}
                        {a.createdBy && ` by ${a.createdBy}`}
                      </span>
                    </td>
                    <td className="hidden px-4 py-2.5 text-muted-foreground sm:table-cell">Adjustment</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{a.amountCents < 0 ? `−${formatCents(-a.amountCents)}` : formatCents(a.amountCents)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="text-sm">
                <tr>
                  <td className="px-4 pt-3 text-right text-muted-foreground" colSpan={2}>
                    Total
                  </td>
                  <td className="px-4 pt-3 text-right font-semibold tabular-nums">{formatCents(inv.totalCents)}</td>
                </tr>
                <tr>
                  <td className="px-4 pt-1 text-right text-muted-foreground" colSpan={2}>
                    Paid
                  </td>
                  <td className="px-4 pt-1 text-right tabular-nums">{formatCents(inv.paidCents)}</td>
                </tr>
                <tr>
                  <td className="px-4 pt-1 pb-4 text-right font-medium" colSpan={2}>
                    Balance due
                  </td>
                  <td className="px-4 pt-1 pb-4 text-right font-semibold tabular-nums">{formatCents(inv.balanceCents)}</td>
                </tr>
              </tfoot>
            </table>
            {inv.memo && <p className="border-t px-4 py-3 text-sm whitespace-pre-wrap text-muted-foreground">{inv.memo}</p>}
          </section>

          <aside className="space-y-4">
            {inv.status === "void" && (
              <div className="rounded-xl border bg-muted/40 p-4 text-sm">
                <p className="font-medium">Voided</p>
                <p className="text-muted-foreground">
                  {inv.voidReason}
                  {inv.voidedAt && ` · ${formatDateTime(inv.voidedAt)}`}
                  {inv.voidedBy && ` · ${inv.voidedBy}`}
                </p>
              </div>
            )}
            <div className="rounded-xl border bg-card p-4 text-sm shadow-xs">
              <p className="mb-1 font-medium">How to pay</p>
              {inv.paymentLinkUrl ? (
                <a href={inv.paymentLinkUrl} target="_blank" rel="noopener noreferrer" className="break-all text-muted-foreground hover:underline">
                  {inv.paymentLinkUrl}
                </a>
              ) : (
                <p className="text-muted-foreground">No payment link on this invoice. Add one on the lease (Edit Lease).</p>
              )}
            </div>
            <div className="rounded-xl border bg-card p-4 text-sm shadow-xs print:hidden">
              <p className="mb-1 font-medium">Payments</p>
              <p className="text-muted-foreground">Recording payments comes in the next update.</p>
            </div>
          </aside>
        </div>
      </EntityWorkspaceLayout>
    </>
  );
}
