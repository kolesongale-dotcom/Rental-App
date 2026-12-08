"use client";

import { useState } from "react";
import { Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import type { LateFeeSettingsView, LeaseLateFeeView } from "@/server/lt/late-fees";
import { saveLateFeeSettingsAction, saveLeaseLateFeeAction, waiveLateFeeAction } from "@/app/(staff)/lt/actions";
import { Field, FormSheet, useSubmit } from "./form";

type Rule = { type: string; amount: string; graceDays: string | number };

/** Fee type, amount and grace days; shared by the company and lease forms. */
function RuleFields({ v, setV, errors, withDefault, companySummary }: { v: Rule; setV: (r: Rule) => void; errors: Record<string, string | undefined>; withDefault?: boolean; companySummary?: string }) {
  const charges = v.type === "flat" || v.type === "percent";
  return (
    <>
      <Field id="type" label="Late fee" error={errors.type}>
        <Select value={v.type} onValueChange={(type) => setV({ ...v, type, amount: type === v.type ? v.amount : "" })}>
          <SelectTrigger id="type" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {withDefault && <SelectItem value="default">Company setting ({companySummary})</SelectItem>}
            <SelectItem value="none">No late fee</SelectItem>
            <SelectItem value="flat">A flat amount</SelectItem>
            <SelectItem value="percent">A percentage of the rent</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      {charges && (
        <>
          <Field id="amount" label={v.type === "flat" ? "Amount ($)" : "Percentage of the invoice's rent (%)"} error={errors.amount}>
            <Input id="amount" inputMode="decimal" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} aria-invalid={!!errors.amount} className="w-32" placeholder={v.type === "flat" ? "50.00" : "5"} />
          </Field>
          <Field id="graceDays" label="Grace period (days after the due date)" error={errors.graceDays} hint="The fee is added the day after the grace period ends, if rent is still unpaid.">
            <Input id="graceDays" inputMode="numeric" value={String(v.graceDays)} onChange={(e) => setV({ ...v, graceDays: e.target.value })} aria-invalid={!!errors.graceDays} className="w-24" />
          </Field>
        </>
      )}
    </>
  );
}

/** Company rule, on the Payments page next to the reminder settings. */
export function LateFeeSettingsButton({ settings }: { settings: LateFeeSettingsView }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState<Rule>({ type: settings.type, amount: settings.amount, graceDays: settings.graceDays });
  const { submit, pending, errors } = useSubmit(() => setOpen(false));
  return (
    <>
      <Button variant="outline" onClick={() => { setV({ type: settings.type, amount: settings.amount, graceDays: settings.graceDays }); setOpen(true); }}>
        <Clock className="size-4" /> Late fees: {settings.type === "none" ? "Off" : "On"}
      </Button>
      {open && (
        <FormSheet open onOpenChange={setOpen} title="Late Fees" description="Added to unpaid rent invoices after the grace period, once per invoice" pending={pending} formError={errors.form} onSubmit={() => submit(() => saveLateFeeSettingsAction(v))}>
          <RuleFields v={v} setV={setV} errors={errors} />
          <p className="text-sm text-muted-foreground">
            The fee goes on the invoice from 8 a.m. and everyone on the lease gets an email notice. Rent that is already late when fees are turned on isn&apos;t charged. A lease can have its own setting, and staff can waive a fee on the invoice.
          </p>
        </FormSheet>
      )}
    </>
  );
}

/** A lease's own rule, from the lease overview. */
export function LeaseLateFeeButton({ leaseId, view }: { leaseId: string; view: LeaseLateFeeView }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState<Rule>(view.form);
  const { submit, pending, errors } = useSubmit(() => setOpen(false));
  return (
    <>
      <Button variant="ghost" size="sm" className="h-7 px-2" onClick={() => { setV(view.form); setOpen(true); }}>
        Change
      </Button>
      {open && (
        <FormSheet open onOpenChange={setOpen} title="Late Fee for This Lease" description="Overrides the company setting for this lease" pending={pending} formError={errors.form} onSubmit={() => submit(() => saveLeaseLateFeeAction(leaseId, v.type === "default" ? { type: "default" } : v))}>
          <RuleFields v={v} setV={setV} errors={errors} withDefault companySummary={view.companySummary} />
        </FormSheet>
      )}
    </>
  );
}

export function WaiveLateFeeButton({ invoiceId, fee }: { invoiceId: string; fee: string }) {
  const [open, setOpen] = useState(false);
  const { submit, pending } = useSubmit(() => setOpen(false));
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        Waive Late Fee
      </Button>
      <ConfirmDialog open={open} onOpenChange={setOpen} title="Waive the late fee?" description={`A ${fee} credit is added to this invoice. The fee line stays on record.`} confirmLabel="Waive Fee" pending={pending} onConfirm={() => submit(() => waiveLateFeeAction(invoiceId))} />
    </>
  );
}
