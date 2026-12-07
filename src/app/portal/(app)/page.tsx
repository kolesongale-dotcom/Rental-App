import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, ExternalLink, FileText, Hourglass } from "lucide-react";
import type { ReactNode } from "react";
import { requireTenant } from "@/lib/auth/tenant-session";
import { formatISODate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { payableLeases, portalHome } from "@/server/portal/data";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/shared/status-badge";
import { formatDate } from "@/components/shared/format";
import { RepairRequestButton, ReportPaymentButton } from "@/components/portal/sheets";

export const metadata: Metadata = { title: "Tenant portal" };

function Card({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-4 shadow-2xs">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const more = (href: string, text: string) => (
  <Link href={href} className="text-xs font-medium text-primary underline-offset-4 hover:underline">
    {text}
  </Link>
);

// Adapted from OpenKOS (Apache-2.0): tenant portal dashboard (payment required / awaiting verification / all caught up).
export default async function PortalHomePage() {
  const t = await requireTenant();
  const [h, payable] = await Promise.all([portalHome(t), payableLeases(t)]);
  const active = h.leases.map((l) => ({ id: l.id, label: `${l.property} · ${l.unit}` }));
  return (
    <>
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Hi {t.firstName}</h1>
        <p className="text-sm text-muted-foreground">{h.leases.length ? h.leases.map((l) => `${l.property} · ${l.unit}`).join(", ") : "You have no active lease right now."}</p>
      </div>

      <section className="rounded-xl border bg-card p-5 shadow-2xs" aria-labelledby="balance-heading">
        {h.balanceCents > 0 ? (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 id="balance-heading" className="text-sm text-muted-foreground">
                {h.overdueCents > 0 ? "Due now (some of it is overdue)" : h.dueNowCents > 0 ? "Due now" : "Next payment"}
              </h2>
              <p className={`text-3xl font-semibold tabular-nums ${h.overdueCents > 0 ? "text-red-600 dark:text-red-400" : ""}`}>
                {formatCents(h.dueNowCents > 0 ? h.dueNowCents : (h.nextInvoice?.balanceCents ?? h.balanceCents))}
              </p>
              {h.balanceCents > (h.dueNowCents || h.nextInvoice?.balanceCents || 0) && (
                <p className="mt-1 text-sm text-muted-foreground">Total of all open invoices: {formatCents(h.balanceCents)}</p>
              )}
              {h.nextInvoice && (
                <p className="mt-1 text-sm text-muted-foreground">
                  Next: <Link href={`/portal/billing/invoices/${h.nextInvoice.id}`} className="font-medium text-foreground underline-offset-4 hover:underline">{h.nextInvoice.number}</Link>, {formatCents(h.nextInvoice.balanceCents)} {h.nextInvoice.overdue ? "was due" : "due"} {formatISODate(h.nextInvoice.dueDate)}
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {h.payLink && (
                <Button asChild>
                  <a href={h.payLink} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="size-4" /> Pay Online
                  </a>
                </Button>
              )}
              <ReportPaymentButton leases={payable} today={h.today} variant={h.payLink ? "outline" : "default"} />
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-3">
            <CheckCircle2 className="size-6 text-green-600 dark:text-green-400" aria-hidden />
            <div>
              <h2 id="balance-heading" className="font-semibold">All caught up</h2>
              <p className="text-sm text-muted-foreground">You don&apos;t owe anything right now.</p>
            </div>
          </div>
        )}
        {h.pending.count > 0 && (
          <p className="mt-4 flex items-center gap-2 rounded-md bg-muted/60 px-3 py-2 text-sm">
            <Hourglass className="size-4 shrink-0 text-amber-600" aria-hidden />
            {formatCents(h.pending.cents)} you reported is waiting to be checked. Your balance updates once it is.
          </p>
        )}
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Repair Requests" action={more("/portal/maintenance", "See all")}>
          {h.tickets.length ? (
            <ul className="mb-3 divide-y">
              {h.tickets.map((x) => (
                <li key={x.id}>
                  <Link href={`/portal/maintenance/${x.id}`} className="flex items-center justify-between gap-3 py-2 hover:underline">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{x.title}</span>
                      <span className="block text-xs text-muted-foreground">Sent {formatDate(x.createdAt)}</span>
                    </span>
                    <StatusBadge domain="ticket" value={x.status} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mb-3 text-sm text-muted-foreground">No open requests.</p>
          )}
          <RepairRequestButton leases={active} />
        </Card>
        <Card title="Documents" action={more("/portal/documents", "Open")}>
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <FileText className="size-4" aria-hidden />
            {h.documents ? `${h.documents} document${h.documents === 1 ? "" : "s"} to view or download, like your lease.` : "Nothing shared with you yet."}
          </p>
        </Card>
      </div>
    </>
  );
}
