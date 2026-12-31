import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { requireTenant } from "@/lib/auth/tenant-session";
import { companyToday } from "@/server/company";
import { formatISODate, formatRange } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { NotFoundError } from "@/lib/permissions/context";
import { payableLeases, portalInvoice } from "@/server/portal/data";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/shared/status-badge";
import { ReportPaymentButton } from "@/components/portal/sheets";

export const metadata: Metadata = { title: "Invoice" };

// Adapted from OpenKOS (Apache-2.0): tenant portal invoice page.
export default async function PortalInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const t = await requireTenant();
  const { id } = await params;
  const inv = await portalInvoice(t, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const [payable, today] = await Promise.all([payableLeases(t), companyToday(t.companyId)]);
  const open = inv.balanceCents > 0;
  return (
    <>
      <Link href="/portal/billing" className="inline-flex items-center gap-1 self-start text-xs text-muted-foreground hover:text-foreground max-lg:-my-3 max-lg:min-h-11 max-lg:text-sm">
        <ArrowLeft className="size-3" /> Billing
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            Invoice {inv.number} <StatusBadge domain="invoice" value={inv.state} />
          </h1>
          <p className="text-sm text-muted-foreground">
            {inv.property} · {inv.unit} · {inv.periodStart && inv.periodEnd ? formatRange(inv.periodStart, inv.periodEnd) : "One-off charge"} · due {formatISODate(inv.dueDate)}
          </p>
        </div>
        {open && (
          <div className="flex flex-wrap gap-2">
            {inv.payLink && (
              <Button asChild>
                <a href={inv.payLink} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="size-4" /> Pay Online
                </a>
              </Button>
            )}
            <ReportPaymentButton leases={payable} today={today} invoiceId={inv.id} variant={inv.payLink ? "outline" : "default"} />
          </div>
        )}
      </div>
      <section className="rounded-xl border bg-card shadow-2xs">
        <table className="w-full text-sm">
          <tbody className="divide-y">
            {inv.lines.map((l) => (
              <tr key={l.id}>
                <td className="px-4 py-2.5">{l.description}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{formatCents(l.amountCents)}</td>
              </tr>
            ))}
            {inv.adjustments.map((a) => (
              <tr key={a.id}>
                <td className="px-4 py-2.5">{a.reason}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{formatCents(a.amountCents)}</td>
              </tr>
            ))}
            <tr className="font-medium">
              <td className="px-4 py-2.5">Total</td>
              <td className="px-4 py-2.5 text-right tabular-nums">{formatCents(inv.totalCents)}</td>
            </tr>
            <tr>
              <td className="px-4 py-2.5 text-muted-foreground">Paid</td>
              <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">{formatCents(inv.paidCents)}</td>
            </tr>
            <tr className="bg-muted/40 font-semibold">
              <td className="px-4 py-2.5">Balance</td>
              <td className="px-4 py-2.5 text-right tabular-nums">{formatCents(inv.balanceCents)}</td>
            </tr>
          </tbody>
        </table>
      </section>
      {inv.payments.length > 0 && (
        <section className="rounded-xl border bg-card shadow-2xs">
          <h2 className="border-b px-4 py-3 text-sm font-semibold">Payments on this invoice</h2>
          <ul className="divide-y">
            {inv.payments.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span>
                  {formatISODate(p.receivedOn)} · {p.number}
                </span>
                <span className="flex items-center gap-2 tabular-nums">
                  {formatCents(p.amountCents)} <StatusBadge domain="payment" value={p.status} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
