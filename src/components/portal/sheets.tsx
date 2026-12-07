"use client";

import { useState } from "react";
import { Banknote, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatISODate } from "@/lib/dates";
import { centsToInput, formatCents } from "@/lib/money";
import { PAYMENT_METHOD_LABELS } from "@/lib/payments/allocate";
import { openRequestAction, reportPaymentAction } from "@/app/portal/actions";
import { DateInput, Field, FormSheet, MoneyInput, useSubmit } from "@/components/lt/form";

// Adapted from OpenKOS (Apache-2.0): tenant portal "submit payment" and "new maintenance ticket".

export type PayableLease = { id: string; label: string; invoices: { id: string; number: string; dueDate: string; balanceCents: number }[] };

const ACCEPT = ".pdf,.jpg,.jpeg,.png,.doc,.docx";
const TENANT_METHODS = ["zelle", "venmo", "ach", "check", "money_order", "cash", "card", "other"] as const;

function Choice({ id, value, onChange, options, invalid }: { id: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; invalid?: boolean }) {
  return (
    <Select value={value || undefined} onValueChange={onChange}>
      <SelectTrigger id={id} className="w-full" aria-invalid={invalid}>
        <SelectValue placeholder="Choose" />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** "I paid": tell the landlord about a payment made outside the portal (it waits for their review). */
export function ReportPaymentButton({ leases, today, invoiceId, label = "I Made a Payment", variant = "default" }: { leases: PayableLease[]; today: string; invoiceId?: string; label?: string; variant?: "default" | "outline" }) {
  const [open, setOpen] = useState(false);
  if (!leases.length) return null;
  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)}>
        <Banknote className="size-4" /> {label}
      </Button>
      {open && <ReportPaymentSheet leases={leases} today={today} invoiceId={invoiceId} onClose={() => setOpen(false)} />}
    </>
  );
}

function ReportPaymentSheet({ leases, today, invoiceId, onClose }: { leases: PayableLease[]; today: string; invoiceId?: string; onClose: () => void }) {
  const start = leases.find((l) => l.invoices.some((i) => i.id === invoiceId)) ?? leases[0];
  const firstInvoice = start.invoices.find((i) => i.id === invoiceId) ?? start.invoices[0];
  const [v, setV] = useState({
    leaseId: start.id,
    invoiceId: firstInvoice?.id ?? "",
    amount: firstInvoice ? centsToInput(firstInvoice.balanceCents) : "",
    receivedOn: today,
    method: "",
    checkNumber: "",
    reference: "",
    notes: "",
  });
  const [proof, setProof] = useState<File | null>(null);
  const lease = leases.find((l) => l.id === v.leaseId) ?? start;
  const set = (k: keyof typeof v) => (x: string) => setV((p) => ({ ...p, [k]: x }));
  const { submit, pending, errors } = useSubmit(onClose);
  return (
    <FormSheet
      open
      onOpenChange={(o) => !o && onClose()}
      title="Tell Us About a Payment"
      description="Paid by Zelle, check or another way? Let us know and we'll update your balance once we've checked it."
      pending={pending}
      submitLabel="Send"
      formError={errors.form}
      onSubmit={() => {
        const f = new FormData();
        for (const [k, x] of Object.entries(v)) if (x) f.set(k, x);
        if (proof) f.set("proof", proof);
        submit(() => reportPaymentAction(f));
      }}
    >
      {leases.length > 1 && (
        <Field id="leaseId" label="Lease" error={errors.leaseId}>
          <Choice id="leaseId" value={v.leaseId} onChange={(id) => setV((p) => ({ ...p, leaseId: id, invoiceId: leases.find((l) => l.id === id)?.invoices[0]?.id ?? "" }))} options={leases.map((l) => ({ value: l.id, label: l.label }))} />
        </Field>
      )}
      <Field id="invoiceId" label="For invoice" error={errors.invoiceId} hint="Anything over this invoice goes to your next open one.">
        <Choice
          id="invoiceId"
          value={v.invoiceId}
          onChange={(id) => setV((p) => ({ ...p, invoiceId: id, amount: centsToInput(lease.invoices.find((i) => i.id === id)?.balanceCents ?? 0) }))}
          options={lease.invoices.map((i) => ({ value: i.id, label: `${i.number} · due ${formatISODate(i.dueDate)} · ${formatCents(i.balanceCents)}` }))}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="amount" label="Amount paid" error={errors.amount}>
          <MoneyInput id="amount" value={v.amount} onChange={set("amount")} invalid={!!errors.amount} />
        </Field>
        <Field id="receivedOn" label="Date paid" error={errors.receivedOn}>
          <DateInput id="receivedOn" value={v.receivedOn} onChange={set("receivedOn")} max={today} invalid={!!errors.receivedOn} />
        </Field>
      </div>
      <Field id="method" label="How you paid" error={errors.method}>
        <Choice id="method" value={v.method} onChange={set("method")} invalid={!!errors.method} options={TENANT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }))} />
      </Field>
      {v.method === "check" && (
        <Field id="checkNumber" label="Check number" optional error={errors.checkNumber}>
          <Input id="checkNumber" value={v.checkNumber} onChange={(e) => set("checkNumber")(e.target.value)} />
        </Field>
      )}
      <Field id="reference" label="Confirmation number" optional error={errors.reference} hint="From your bank or payment app, if there is one.">
        <Input id="reference" value={v.reference} onChange={(e) => set("reference")(e.target.value)} />
      </Field>
      <Field id="proof" label="Proof of payment" optional error={errors.proof} hint="A screenshot, receipt or photo of the check. PDF, JPG or PNG, up to 10 MB.">
        <Input id="proof" type="file" accept={ACCEPT} onChange={(e) => setProof(e.target.files?.[0] ?? null)} aria-invalid={!!errors.proof} />
      </Field>
      <Field id="notes" label="Note" optional error={errors.notes}>
        <Textarea id="notes" rows={2} value={v.notes} onChange={(e) => set("notes")(e.target.value)} />
      </Field>
    </FormSheet>
  );
}

export function RepairRequestButton({ leases }: { leases: { id: string; label: string }[] }) {
  const [open, setOpen] = useState(false);
  if (!leases.length) return null;
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Wrench className="size-4" /> Request a Repair
      </Button>
      {open && <RepairRequestSheet leases={leases} onClose={() => setOpen(false)} />}
    </>
  );
}

function RepairRequestSheet({ leases, onClose }: { leases: { id: string; label: string }[]; onClose: () => void }) {
  const [v, setV] = useState({ leaseId: leases[0].id, title: "", description: "", urgent: false });
  const [photos, setPhotos] = useState<File[]>([]);
  const { submit, pending, errors } = useSubmit(onClose);
  return (
    <FormSheet
      open
      onOpenChange={(o) => !o && onClose()}
      title="Request a Repair"
      description="Tell us what's wrong. In an emergency (fire, gas smell, flooding) call 911 or your landlord right away."
      pending={pending}
      submitLabel="Send Request"
      formError={errors.form}
      onSubmit={() => {
        const f = new FormData();
        f.set("leaseId", v.leaseId);
        f.set("title", v.title);
        f.set("description", v.description);
        f.set("urgent", String(v.urgent));
        for (const p of photos) f.append("photos", p);
        submit(() => openRequestAction(f));
      }}
    >
      {leases.length > 1 && (
        <Field id="leaseId" label="Home" error={errors.leaseId}>
          <Choice id="leaseId" value={v.leaseId} onChange={(leaseId) => setV((p) => ({ ...p, leaseId }))} options={leases.map((l) => ({ value: l.id, label: l.label }))} />
        </Field>
      )}
      <Field id="title" label="What needs fixing?" error={errors.title}>
        <Input id="title" value={v.title} onChange={(e) => setV((p) => ({ ...p, title: e.target.value }))} placeholder="e.g. Kitchen sink is leaking" aria-invalid={!!errors.title} />
      </Field>
      <Field id="description" label="Details" optional error={errors.description} hint="Where it is, when it started, and good times to come in.">
        <Textarea id="description" rows={4} value={v.description} onChange={(e) => setV((p) => ({ ...p, description: e.target.value }))} />
      </Field>
      <Field id="photos" label="Photos" optional error={errors.photos} hint="Up to 5 files. JPG, PNG or PDF, up to 10 MB each.">
        <Input id="photos" type="file" multiple accept={ACCEPT} onChange={(e) => setPhotos([...(e.target.files ?? [])].slice(0, 5))} aria-invalid={!!errors.photos} />
      </Field>
      <label htmlFor="urgent" className="flex items-start gap-3 text-sm">
        <Checkbox id="urgent" checked={v.urgent} onCheckedChange={(c) => setV((p) => ({ ...p, urgent: c === true }))} className="mt-0.5" />
        <span>
          This is urgent
          <span className="block text-muted-foreground">No heat, no water, a leak that won&apos;t stop, a broken lock.</span>
        </span>
      </label>
    </FormSheet>
  );
}
