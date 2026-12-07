"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { InputError } from "@/components/shared/input-error";
import { formatCents, parseDollars } from "@/lib/money";
import { addDays } from "@/lib/dates";
import { adjustInvoiceAction, createManualInvoiceAction, voidInvoiceAction } from "@/app/(staff)/lt/actions";
import { DateInput, Field, FormSheet, MoneyInput, useSubmit } from "./form";

type InvoiceFacts = { id: string; number: string; totalCents: number; paidCents: number };

// Adapted from OpenKOS (Apache-2.0): AdjustInvoice (charges and credits are new rows; nothing is edited).
export function AdjustInvoiceSheet({ invoice, open, onOpenChange }: { invoice: InvoiceFacts; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [v, setV] = useState({ type: "charge", amount: "", reason: "" });
  const { submit, pending, errors } = useSubmit(() => onOpenChange(false));
  const cents = parseDollars(v.amount) ?? 0;
  const newTotal = invoice.totalCents + (v.type === "credit" ? -cents : cents);
  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Adjust Invoice"
      description={invoice.number}
      pending={pending}
      submitLabel="Add Adjustment"
      formError={errors.form}
      onSubmit={() => submit(() => adjustInvoiceAction(invoice.id, v))}
    >
      <Field id="type" label="Type" error={errors.type}>
        <Select value={v.type} onValueChange={(type) => setV((p) => ({ ...p, type }))}>
          <SelectTrigger id="type" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="charge">Charge (adds to the bill, e.g. late fee)</SelectItem>
            <SelectItem value="credit">Credit (reduces the bill, e.g. discount)</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <Field id="amount" label="Amount" error={errors.amount}>
        <MoneyInput id="amount" value={v.amount} onChange={(amount) => setV((p) => ({ ...p, amount }))} invalid={!!errors.amount} />
      </Field>
      <Field id="reason" label="Reason" error={errors.reason} hint="Shown on the invoice">
        <Input id="reason" value={v.reason} onChange={(e) => setV((p) => ({ ...p, reason: e.target.value }))} aria-invalid={!!errors.reason} />
      </Field>
      <div className="space-y-1 rounded-lg border bg-muted/30 p-3 text-sm">
        <div className="flex justify-between">
          <span className="text-muted-foreground">Current total</span>
          <span className="tabular-nums">{formatCents(invoice.totalCents)}</span>
        </div>
        <div className="flex justify-between font-medium">
          <span>New total</span>
          <span className="tabular-nums">{formatCents(newTotal)}</span>
        </div>
      </div>
    </FormSheet>
  );
}

export function VoidInvoiceDialog({ invoice, open, onOpenChange }: { invoice: InvoiceFacts; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [reason, setReason] = useState("");
  const { submit, pending, errors } = useSubmit(() => onOpenChange(false));
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Void invoice"
      description={
        <>
          Void <span className="font-medium">{invoice.number}</span> for {formatCents(invoice.totalCents)}? A void invoice stays on record but is no longer owed.
          This cannot be undone.
        </>
      }
      confirmLabel="Void Invoice"
      destructive
      pending={pending}
      onConfirm={() => submit(() => voidInvoiceAction(invoice.id, { reason }))}
    >
      <Field id="reason" label="Reason" error={errors.reason ?? errors.form}>
        <Input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Billed in error" aria-invalid={!!errors.reason} />
      </Field>
    </ConfirmDialog>
  );
}

type Line = { kind: string; description: string; amount: string };

/** One-off invoice for a lease (repair charge, utilities, fees), outside the rent schedule. */
export function ManualInvoiceSheet({ leaseId, today, open, onOpenChange }: { leaseId: string; today: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const [dueDate, setDueDate] = useState(addDays(today, 14));
  const [memo, setMemo] = useState("");
  const [lines, setLines] = useState<Line[]>([{ kind: "fee", description: "", amount: "" }]);
  const { submit, pending, errors } = useSubmit((r) => {
    onOpenChange(false);
    if (r.values?.id) router.push(`/lt/leases/${leaseId}/invoices/${r.values.id}`);
  });
  const total = lines.reduce((n, l) => n + (parseDollars(l.amount) ?? 0), 0);
  const lineError = errors.lines ?? Object.entries(errors).find(([k]) => k.startsWith("lines."))?.[1];
  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      wide
      title="New Invoice"
      description="Bill a one-off charge to this lease"
      pending={pending}
      submitLabel="Create Invoice"
      formError={errors.form}
      onSubmit={() => submit(() => createManualInvoiceAction({ leaseId, dueDate, memo, lines }))}
    >
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Lines</legend>
        {lines.map((l, i) => (
          <div key={i} className="grid grid-cols-[8rem_1fr_8rem_auto] gap-2">
            <Select value={l.kind} onValueChange={(kind) => setLines((p) => p.map((x, j) => (j === i ? { ...x, kind } : x)))}>
              <SelectTrigger aria-label="Kind" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="fee">Fee</SelectItem>
                <SelectItem value="late_fee">Late fee</SelectItem>
                <SelectItem value="other">Other</SelectItem>
              </SelectContent>
            </Select>
            <Input
              id={`lines-${i}-description`}
              aria-label="Description"
              placeholder="Description"
              value={l.description}
              onChange={(e) => setLines((p) => p.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))}
              aria-invalid={!!errors[`lines.${i}.description`]}
            />
            <MoneyInput
              id={`lines-${i}-amount`}
              value={l.amount}
              onChange={(amount) => setLines((p) => p.map((x, j) => (j === i ? { ...x, amount } : x)))}
              invalid={!!errors[`lines.${i}.amount`]}
            />
            <Button type="button" variant="ghost" size="icon" aria-label="Remove line" disabled={lines.length === 1} onClick={() => setLines((p) => p.filter((_, j) => j !== i))}>
              <Trash2 className="size-4" />
            </Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => setLines((p) => [...p, { kind: "fee", description: "", amount: "" }])}>
          <Plus className="size-4" /> Add line
        </Button>
        <InputError message={lineError} />
        <p className="text-right text-sm font-medium tabular-nums">Total {formatCents(total)}</p>
      </fieldset>
      <Field id="dueDate" label="Due date" error={errors.dueDate}>
        <DateInput id="dueDate" value={dueDate} min={today} onChange={setDueDate} invalid={!!errors.dueDate} />
      </Field>
      <Field id="memo" label="Memo" optional error={errors.memo} hint="Shown on the invoice">
        <Textarea id="memo" rows={2} value={memo} onChange={(e) => setMemo(e.target.value)} />
      </Field>
    </FormSheet>
  );
}
