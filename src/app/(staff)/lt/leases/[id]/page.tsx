import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { requireStaff } from "@/lib/auth/session";
import { can, canProperty } from "@/lib/permissions/authorize";
import { NoAccess } from "@/components/shell/no-access";
import { StatusBadge } from "@/components/shared/status-badge";
import { CopyButton } from "@/components/shared/copy-button";
import { formatISODate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { billingLabel } from "@/lib/leases/schedule";
import { dueDayText } from "@/components/lt/lease-format";
import { LeaseFrame, loadLeaseFrame } from "./frame";
import { getLeaseLateFee } from "@/server/lt/late-fees";
import { LeaseLateFeeButton } from "@/components/lt/late-fee-forms";

export const metadata: Metadata = { title: "Lease" };

const REASONS: Record<string, string> = {
  end_of_contract: "End of Contract",
  voluntary_move: "Voluntary Move",
  policy_violation: "Policy Violation",
  eviction: "Eviction",
  other: "Other",
};

function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
      <header className="flex items-center justify-between gap-2 border-b px-4 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {action}
      </header>
      <dl className="divide-y">{children}</dl>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-4 py-2.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium">{children}</dd>
    </div>
  );
}

// Adapted from OpenKOS (Apache-2.0): lease-overview.
export default async function LeaseOverviewPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "leases.view")) return <NoAccess />;
  const { id } = await params;
  const [data, lateFee] = await Promise.all([loadLeaseFrame(ctx, id), getLeaseLateFee(ctx, id)]);
  const l = data.lease;
  const canEditFee = l.status === "active" && can(ctx, "leases.update") && canProperty(ctx, l.property.id);
  const s = l.depositSettlement;
  return (
    <LeaseFrame data={data} active="overview">
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <Section title="Tenants">
            {l.tenants.map((t) => (
              <Row key={t.id} label={t.isPrimary ? "Primary tenant" : "Co-tenant"}>
                <Link href={`/lt/tenants/${t.id}`} className="hover:underline">
                  {t.name}
                </Link>
                {t.phone && <span className="block text-xs font-normal text-muted-foreground">{t.phone}</span>}
              </Row>
            ))}
            {l.occupants.length > 0 && (
              <Row label="Other occupants">{l.occupants.map((o) => o.name + (o.relationship ? ` (${o.relationship})` : "")).join(", ")}</Row>
            )}
          </Section>

          <Section title="Terms">
            <Row label="Property">
              <Link href={`/lt/properties/${l.property.id}`} className="hover:underline">
                {l.property.name}
              </Link>
            </Row>
            <Row label="Unit">
              <Link href={`/lt/properties/${l.property.id}/units/${l.unit.id}`} className="hover:underline">
                {l.unit.name}
              </Link>
            </Row>
            <Row label="Start">{formatISODate(l.startDate)}</Row>
            <Row label="End">{l.endDate ? formatISODate(l.endDate) : "Month-to-month"}</Row>
            {l.terminationDate && <Row label="Move-out recorded">{formatISODate(l.terminationDate)}</Row>}
            {l.moveOutReason && <Row label="Move-out reason">{REASONS[l.moveOutReason] ?? l.moveOutReason}</Row>}
            <Row label="Rent">
              <span className="tabular-nums">
                {formatCents(l.rentCents)}
                {billingLabel(l.billingInterval, l.billingCount)}
              </span>
            </Row>
            <Row label="Due">{dueDayText(l)}</Row>
            <Row label="Billing">{l.billingStrategy === "advance" ? "In advance" : "In arrears"}</Row>
            <Row label="Partial periods">{l.prorate ? "Prorated" : "Not prorated"}</Row>
            <Row label="Late fee">
              <span className="flex items-center justify-end gap-1">
                <span className={lateFee.usesDefault ? "font-normal" : undefined}>
                  {lateFee.summary}
                  {lateFee.usesDefault && <span className="block text-xs text-muted-foreground">Company setting</span>}
                </span>
                {canEditFee && <LeaseLateFeeButton leaseId={l.id} view={lateFee} />}
              </span>
            </Row>
            {l.previousLease && (
              <Row label="Renewed from">
                <Link href={`/lt/leases/${l.previousLease.id}`} className="font-mono text-xs hover:underline">
                  {l.previousLease.reference}
                </Link>
              </Row>
            )}
            {l.nextLease && (
              <Row label="Renewed as">
                <Link href={`/lt/leases/${l.nextLease.id}`} className="font-mono text-xs hover:underline">
                  {l.nextLease.reference}
                </Link>
              </Row>
            )}
          </Section>
        </div>

        <div className="space-y-6">
          <Section title="Balance">
            <Row label="Due now">
              <span className="tabular-nums">{formatCents(l.dueNowCents)}</span>
            </Row>
            <Row label="Overdue">
              <span className={`tabular-nums ${l.overdueCents > 0 ? "text-red-600 dark:text-red-400" : ""}`}>{formatCents(l.overdueCents)}</span>
            </Row>
            {l.nextPayment && (
              <Row label="Next payment">
                <span className="tabular-nums">
                  {formatCents(l.nextPayment.cents)} <span className="font-normal text-muted-foreground">due {formatISODate(l.nextPayment.dueDate)}</span>
                </span>
              </Row>
            )}
            <Row label="Payment link">
              {l.paymentLinkUrl ? (
                <span className="flex items-center justify-end gap-1">
                  <a href={l.paymentLinkUrl} target="_blank" rel="noopener noreferrer" className="max-w-56 truncate font-normal hover:underline">
                    {l.paymentLinkUrl.replace(/^https:\/\//, "")}
                  </a>
                  <CopyButton value={l.paymentLinkUrl} label="Copy payment link" />
                </span>
              ) : (
                <span className="font-normal text-muted-foreground">None. Add one with Edit Lease.</span>
              )}
            </Row>
          </Section>

          <Section title="Security deposit" action={s && <StatusBadge domain="settlement" value={s.status} />}>
            <Row label="Amount">
              <span className="tabular-nums">{formatCents(l.depositCents)}</span>
            </Row>
            <Row label="Received">{l.depositReceivedOn ? formatISODate(l.depositReceivedOn) : <span className="font-normal text-muted-foreground">Not recorded</span>}</Row>
            {s && (
              <>
                {s.deductions.map((d) => (
                  <Row key={d.id} label={`Deduction: ${d.reason}`}>
                    <span className="tabular-nums">−{formatCents(d.amountCents)}</span>
                  </Row>
                ))}
                <Row label="Refund to tenant">
                  <span className="tabular-nums">{formatCents(s.refundCents)}</span>
                </Row>
                {s.settledOn && <Row label={s.status === "settled" ? "Settled on" : "Settlement date"}>{formatISODate(s.settledOn)}</Row>}
                {s.refundReference && <Row label="Refund reference">{s.refundReference}</Row>}
              </>
            )}
          </Section>

          {l.notes && (
            <section className="rounded-xl border bg-card p-4 shadow-xs">
              <h2 className="mb-2 text-sm font-semibold">Notes</h2>
              <p className="text-sm whitespace-pre-wrap text-muted-foreground">{l.notes}</p>
            </section>
          )}
        </div>
      </div>
    </LeaseFrame>
  );
}
