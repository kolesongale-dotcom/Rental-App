import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { orNotFound } from "@/lib/page-guard";
import { formatISODate, formatRange } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { getPayment } from "@/server/lt/payments";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { EntityWorkspaceLayout } from "@/components/shared/entity-workspace-layout";
import { StatusBadge } from "@/components/shared/status-badge";
import { formatDateTime } from "@/components/shared/format";
import { methodText } from "@/components/lt/lease-format";
import { PaymentActions } from "./payment-actions";

export const metadata: Metadata = { title: "Payment" };

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium">{children}</dd>
    </div>
  );
}

const address = (a: { address1: string | null; address2?: string | null; city: string | null; state: string | null; zip: string | null }) =>
  [a.address1, a.address2, [a.city, [a.state, a.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ")].filter(Boolean);

/** Payment detail; the main card prints as the tenant's receipt. */
export default async function PaymentPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "payments.view")) return <NoAccess />;
  const { id } = await params;
  const p = await orNotFound(getPayment(ctx, id));
  const counted = p.status === "confirmed";
  return (
    <>
      <ModuleHeader crumbs={[{ title: "Payments", href: "/lt/payments" }, { title: p.number }]} />
      <EntityWorkspaceLayout
        title={`Payment ${p.number}`}
        subtitle={`${p.tenant?.name ?? "—"} · ${p.property.name}, ${p.unit.name}`}
        backHref="/lt/payments"
        backLabel="Back to payments"
        badges={<StatusBadge domain="payment" value={p.status} />}
        actions={<PaymentActions payment={p} can={{ verify: can(ctx, "payments.verify"), void: can(ctx, "payments.void") }} />}
      >
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <section className="overflow-hidden rounded-xl border bg-card shadow-xs print:border-0 print:shadow-none">
            <header className="flex flex-wrap items-start justify-between gap-4 border-b p-4">
              <div className="text-sm">
                <p className="font-semibold">{p.company.legalName ?? p.company.name}</p>
                {address(p.company).map((l) => (
                  <p key={l} className="text-muted-foreground">
                    {l}
                  </p>
                ))}
                {(p.company.phone || p.company.email) && <p className="text-muted-foreground">{[p.company.phone, p.company.email].filter(Boolean).join(" · ")}</p>}
              </div>
              <div className="text-right">
                <p className="text-xs tracking-wide text-muted-foreground uppercase">{counted ? "Payment receipt" : "Payment record"}</p>
                <p className="font-mono text-sm">{p.number}</p>
              </div>
            </header>
            <div className="grid gap-6 border-b p-4 sm:grid-cols-2">
              <div className="text-sm">
                <p className="text-xs text-muted-foreground">Received from</p>
                <p className="font-medium">{p.tenant?.name ?? "—"}</p>
                <p className="text-muted-foreground">{p.unit.name}</p>
                {address(p.propertyAddress).map((l) => (
                  <p key={l} className="text-muted-foreground">
                    {l}
                  </p>
                ))}
              </div>
              <dl>
                <Row label="Date received">{formatISODate(p.receivedOn)}</Row>
                <Row label="Method">{methodText(p)}</Row>
                {p.reference && <Row label="Reference">{p.reference}</Row>}
                <Row label="Lease">
                  <Link href={`/lt/leases/${p.lease.id}`} className="tap font-mono text-xs hover:underline">
                    {p.lease.reference}
                  </Link>
                </Row>
              </dl>
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/50 text-left text-muted-foreground">
                  <th className="px-4 py-2.5 font-medium">Applied to</th>
                  <th className="hidden px-4 py-2.5 font-medium sm:table-cell">For</th>
                  <th className="px-4 py-2.5 text-right font-medium">Amount</th>
                  <th className="hidden px-4 py-2.5 text-right font-medium sm:table-cell print:table-cell">Still owed</th>
                </tr>
              </thead>
              <tbody>
                {p.lines.map((l) => (
                  <tr key={l.invoiceId} className="border-b">
                    <td className="px-4 py-2.5">
                      <Link href={`/lt/leases/${p.lease.id}/invoices/${l.invoiceId}`} className="tap font-mono text-xs hover:underline">
                        {l.number}
                      </Link>
                    </td>
                    <td className="hidden px-4 py-2.5 text-muted-foreground sm:table-cell">
                      {l.periodStart && l.periodEnd ? `Rent ${formatRange(l.periodStart, l.periodEnd)}` : `Due ${formatISODate(l.dueDate)}`}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{formatCents(l.amountCents)}</td>
                    <td className="hidden px-4 py-2.5 text-right text-muted-foreground tabular-nums sm:table-cell print:table-cell">
                      {counted ? (l.invoiceBalanceCents > 0 ? formatCents(l.invoiceBalanceCents) : "Paid in full") : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td className="px-4 py-3 text-right font-medium sm:hidden">Total</td>
                  <td className="hidden px-4 py-3 text-right font-medium sm:table-cell" colSpan={2}>
                    Total
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatCents(p.amountCents)}</td>
                  <td className="hidden sm:table-cell" />
                </tr>
              </tfoot>
            </table>
            {!counted && (
              <p className="border-t px-4 py-3 text-sm text-muted-foreground">
                {p.status === "pending" ? "Reported by the tenant. Not counted until confirmed." : "This payment does not count toward any invoice."}
              </p>
            )}
          </section>

          <aside className="space-y-4 print:hidden">
            {(p.status === "void" || p.status === "rejected") && (
              <div className="rounded-xl border bg-muted/40 p-4 text-sm">
                <p className="font-medium">{p.status === "void" ? "Voided" : "Rejected"}</p>
                <p className="text-muted-foreground">
                  {p.status === "void" ? p.voidReason : p.rejectReason}
                  {p.status === "void" && p.voidedAt && ` · ${formatDateTime(p.voidedAt)}`}
                  {p.status === "void" && p.voidedBy && ` · ${p.voidedBy}`}
                  {p.status === "rejected" && p.confirmedBy && ` · ${p.confirmedBy}`}
                </p>
              </div>
            )}
            <div className="rounded-xl border bg-card p-4 shadow-xs">
              <p className="mb-2 text-sm font-medium">History</p>
              <dl>
                <Row label="Recorded">
                  <span className="font-normal">
                    {formatDateTime(p.createdAt)}
                    {p.recordedBy && <span className="block text-xs text-muted-foreground">{p.source === "tenant" ? "Reported by tenant" : p.recordedBy}</span>}
                  </span>
                </Row>
                {p.status !== "rejected" && p.confirmedAt && (
                  <Row label="Confirmed">
                    <span className="font-normal">
                      {formatDateTime(p.confirmedAt)}
                      {p.confirmedBy && <span className="block text-xs text-muted-foreground">{p.confirmedBy}</span>}
                    </span>
                  </Row>
                )}
              </dl>
            </div>
            {p.proof.length > 0 && (
              <div className="rounded-xl border bg-card p-4 text-sm shadow-xs print:hidden">
                <p className="mb-2 font-medium">Proof from tenant</p>
                <ul className="space-y-1">
                  {p.proof.map((d) => (
                    <li key={d.id}>
                      <a href={`/api/files/${d.fileId}`} target="_blank" rel="noopener" className="tap text-primary underline-offset-4 hover:underline">
                        {d.title}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {p.notes && (
              <div className="rounded-xl border bg-card p-4 text-sm shadow-xs">
                <p className="mb-1 font-medium">Notes</p>
                <p className="whitespace-pre-wrap text-muted-foreground">{p.notes}</p>
              </div>
            )}
          </aside>
        </div>
      </EntityWorkspaceLayout>
    </>
  );
}
