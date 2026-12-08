"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { formatISODate, formatMonthYear } from "@/lib/dates";
import { centsToInput, formatCents, parseDollars } from "@/lib/money";
import { allocatePayment, PAYMENT_METHOD_LABELS, PAYMENT_METHODS } from "@/lib/payments/allocate";
import type { PaymentDeps } from "@/server/lt/payments";
import type { ReminderSettingsView } from "@/server/lt/reminders";
import { recordPaymentAction, saveReminderSettingsAction, verifyPaymentAction, voidPaymentAction } from "@/app/(staff)/lt/actions";
import { DateInput, Field, FormSheet, MoneyInput, SectionTitle, useSubmit } from "./form";

const OLDEST = "__oldest";
const invoiceLabel = (i: PaymentDeps["openInvoices"][number]) =>
  `${i.periodStart ? formatMonthYear(i.periodStart) : "One-off"} · ${i.number}`;

// Adapted from OpenKOS (Apache-2.0): record-payment-sheet. One payment can cover several
// invoices of the lease: the chosen one first, then oldest due first (shown live below).
export function RecordPaymentSheet({
  deps,
  invoiceId,
  open,
  onOpenChange,
}: {
  deps: PaymentDeps;
  invoiceId?: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const preferred = deps.openInvoices.find((i) => i.id === invoiceId) ?? deps.openInvoices[0];
  const owed = deps.openInvoices.reduce((s, i) => s + i.balanceCents, 0);
  const [v, setV] = useState({
    amount: preferred ? centsToInput(preferred.balanceCents) : "",
    receivedOn: deps.today,
    method: "check",
    checkNumber: "",
    reference: "",
    tenantId: deps.payers[0]?.id ?? "",
    notes: "",
    invoiceId: invoiceId && preferred?.id === invoiceId ? invoiceId : OLDEST,
  });
  const set = (k: keyof typeof v) => (val: string) => setV((p) => ({ ...p, [k]: val }));
  const { submit, pending, errors } = useSubmit(() => onOpenChange(false));
  const cents = parseDollars(v.amount) ?? 0;
  const chosen = v.invoiceId === OLDEST ? null : v.invoiceId;
  const plan = cents > 0 ? allocatePayment(deps.openInvoices, cents, chosen) : [];
  const byId = new Map(deps.openInvoices.map((i) => [i.id, i]));
  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Record Payment"
      description={`Lease ${deps.leaseReference} · ${formatCents(owed)} open`}
      pending={pending}
      submitLabel="Record Payment"
      formError={errors.form}
      onSubmit={() => submit(() => recordPaymentAction(deps.leaseId, { ...v, invoiceId: chosen ?? "" }))}
    >
      <div className="space-y-4">
        <SectionTitle n={1}>Payment</SectionTitle>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="amount" label="Amount" error={errors.amount}>
            <MoneyInput id="amount" value={v.amount} onChange={set("amount")} invalid={!!errors.amount} />
          </Field>
          <Field id="receivedOn" label="Received on" error={errors.receivedOn}>
            <DateInput id="receivedOn" value={v.receivedOn} onChange={set("receivedOn")} max={deps.today} invalid={!!errors.receivedOn} />
          </Field>
          <Field id="method" label="Method" error={errors.method}>
            <Select value={v.method} onValueChange={set("method")}>
              <SelectTrigger id="method" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAYMENT_METHODS.map((m) => (
                  <SelectItem key={m} value={m}>
                    {PAYMENT_METHOD_LABELS[m]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {v.method === "check" ? (
            <Field id="checkNumber" label="Check number" error={errors.checkNumber} optional>
              <Input id="checkNumber" inputMode="numeric" value={v.checkNumber} onChange={(e) => set("checkNumber")(e.target.value)} />
            </Field>
          ) : (
            <Field id="reference" label="Reference" error={errors.reference} optional>
              <Input id="reference" value={v.reference} onChange={(e) => set("reference")(e.target.value)} placeholder="Confirmation number" />
            </Field>
          )}
        </div>
        {deps.payers.length > 1 && (
          <Field id="tenantId" label="Paid by" error={errors.tenantId}>
            <Select value={v.tenantId} onValueChange={set("tenantId")}>
              <SelectTrigger id="tenantId" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {deps.payers.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                    {p.isPrimary ? " (primary)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}
      </div>

      <div className="space-y-4">
        <SectionTitle n={2}>Apply to</SectionTitle>
        <Field id="invoiceId" label="Invoice" hint="Anything left over goes to the oldest open invoices.">
          <Select value={v.invoiceId} onValueChange={set("invoiceId")}>
            <SelectTrigger id="invoiceId" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={OLDEST}>Oldest first</SelectItem>
              {deps.openInvoices.map((i) => (
                <SelectItem key={i.id} value={i.id}>
                  {invoiceLabel(i)} · {formatCents(i.balanceCents)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <div className="rounded-lg border bg-muted/30 text-sm" aria-live="polite">
          {plan === null ? (
            <p className="p-3 text-destructive">That&apos;s more than this lease owes ({formatCents(owed)}).</p>
          ) : plan.length === 0 ? (
            <p className="p-3 text-muted-foreground">Enter an amount to see how it&apos;s applied.</p>
          ) : (
            <ul className="divide-y">
              {plan.map((a) => {
                const i = byId.get(a.invoiceId)!;
                const left = i.balanceCents - a.amountCents;
                return (
                  <li key={a.invoiceId} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="min-w-0">
                      <span className="block truncate">{invoiceLabel(i)}</span>
                      <span className="text-xs text-muted-foreground">
                        Due {formatISODate(i.dueDate)} · {left === 0 ? "paid in full" : `${formatCents(left)} left`}
                      </span>
                    </span>
                    <span className="font-medium tabular-nums">{formatCents(a.amountCents)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      <Field id="notes" label="Notes" error={errors.notes} optional>
        <Textarea id="notes" rows={2} value={v.notes} onChange={(e) => set("notes")(e.target.value)} />
      </Field>
    </FormSheet>
  );
}

type PaymentFacts = { id: string; number: string; amountCents: number };

export function VoidPaymentDialog({ payment, open, onOpenChange }: { payment: PaymentFacts; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [reason, setReason] = useState("");
  const { submit, pending, errors } = useSubmit(() => onOpenChange(false));
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Void payment"
      description={
        <>
          Void <span className="font-medium">{payment.number}</span> for {formatCents(payment.amountCents)}? Use this for a bounced check or a payment
          entered by mistake. The invoices it paid become open again. This cannot be undone.
        </>
      }
      confirmLabel="Void Payment"
      destructive
      pending={pending}
      onConfirm={() => submit(() => voidPaymentAction(payment.id, { reason }))}
    >
      <Field id="reason" label="Reason" error={errors.reason ?? errors.form}>
        <Input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Check returned unpaid" aria-invalid={!!errors.reason} />
      </Field>
    </ConfirmDialog>
  );
}

// Adapted from OpenKOS (Apache-2.0): VerifyPayment (confirm or reject a reported payment).
export function ReviewPaymentDialog({
  payment,
  decision,
  open,
  onOpenChange,
}: {
  payment: PaymentFacts;
  decision: "confirm" | "reject";
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const [reason, setReason] = useState("");
  const { submit, pending, errors } = useSubmit(() => onOpenChange(false));
  const reject = decision === "reject";
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={reject ? "Reject payment" : "Confirm payment"}
      description={
        reject ? (
          <>
            Reject <span className="font-medium">{payment.number}</span>? Use this when the money never arrived. It won&apos;t count toward any invoice.
          </>
        ) : (
          <>
            Confirm you received <span className="font-medium">{formatCents(payment.amountCents)}</span> ({payment.number})? It will count toward its invoices.
          </>
        )
      }
      confirmLabel={reject ? "Reject Payment" : "Confirm Payment"}
      destructive={reject}
      pending={pending}
      onConfirm={() => submit(() => verifyPaymentAction(payment.id, { decision, reason }))}
    >
      {reject && (
        <Field id="reason" label="Reason" error={errors.reason ?? errors.form}>
          <Input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Not in the bank account" aria-invalid={!!errors.reason} />
        </Field>
      )}
    </ConfirmDialog>
  );
}

/** Company-wide reminder settings (from OpenKOS settings → reminders). */
export function ReminderSettingsSheet({ settings, open, onOpenChange }: { settings: ReminderSettingsView; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [v, setV] = useState({ enabled: settings.enabled, review: settings.review, daysBefore: String(settings.daysBefore), overdueDays: settings.overdueDays.join(", ") });
  const { submit, pending, errors } = useSubmit(() => onOpenChange(false));
  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Rent Reminders"
      description="Emails to everyone on the lease about open invoices"
      pending={pending}
      formError={errors.form}
      onSubmit={() => submit(() => saveReminderSettingsAction(v))}
    >
      <label htmlFor="enabled" className="flex items-start justify-between gap-4 rounded-lg border p-3">
        <span>
          <span className="block text-sm font-medium">Send reminders automatically</span>
          <span className="block text-sm text-muted-foreground">Sent from 8 a.m. Each reminder goes out once. Tenants without an email are skipped.</span>
        </span>
        <Switch id="enabled" checked={v.enabled} onCheckedChange={(enabled) => setV((p) => ({ ...p, enabled }))} />
      </label>
      <label htmlFor="review" className="flex items-start justify-between gap-4 rounded-lg border p-3">
        <span>
          <span className="block text-sm font-medium">Review before sending</span>
          <span className="block text-sm text-muted-foreground">Automatic reminders and late-fee notices wait in Admin → Email → Outbox until you send them.</span>
        </span>
        <Switch id="review" checked={v.review} onCheckedChange={(review) => setV((p) => ({ ...p, review }))} />
      </label>
      <Field id="daysBefore" label="Days before the due date" error={errors.daysBefore} hint="0 turns the early reminder off. A reminder is also sent on the due date.">
        <Input
          id="daysBefore"
          inputMode="numeric"
          value={v.daysBefore}
          onChange={(e) => setV((p) => ({ ...p, daysBefore: e.target.value }))}
          aria-invalid={!!errors.daysBefore}
          className="w-24"
        />
      </Field>
      <Field id="overdueDays" label="Days after the due date (if still unpaid)" error={errors.overdueDays} hint="Separate with commas, e.g. 1, 3, 7">
        <Input id="overdueDays" value={v.overdueDays} onChange={(e) => setV((p) => ({ ...p, overdueDays: e.target.value }))} aria-invalid={!!errors.overdueDays} />
      </Field>
    </FormSheet>
  );
}
