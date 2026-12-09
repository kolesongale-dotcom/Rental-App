"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { InputError } from "@/components/shared/input-error";
import { addDays, addMonths, formatISODate } from "@/lib/dates";
import { centsToInput, formatCents, parseDollars } from "@/lib/money";
import { moveOutLeaseAction, renewLeaseAction, settleDepositAction, updateLeaseAction } from "@/app/(staff)/lt/actions";
import type { LeasableUnit } from "@/server/portfolio";
import { DateInput, Field, FormSheet, MoneyInput, SectionTitle, useSubmit } from "./form";

/** The lease facts the action sheets need (a subset of LeaseRow / LeaseDetail). */
export type LeaseSummary = {
  id: string;
  reference: string;
  status: string;
  startDate: string;
  endDate: string | null;
  continuesMonthToMonth: boolean;
  rentCents: number;
  depositCents: number;
  depositReceivedOn: string | null;
  paymentLinkUrl: string | null;
  notes: string | null;
  overdueCents: number;
  unit: { id: string; name: string; kind?: string };
  property: { id: string; name: string };
  tenants: { id: string; name: string; isPrimary: boolean }[];
  occupants?: { name: string; relationship: string | null }[];
};

const MOVE_OUT_REASONS = [
  { value: "end_of_contract", label: "End of Contract" },
  { value: "voluntary_move", label: "Voluntary Move" },
  { value: "policy_violation", label: "Policy Violation" },
  { value: "eviction", label: "Eviction" },
  { value: "other", label: "Other" },
];

const tenantNames = (l: LeaseSummary) => l.tenants.map((t) => t.name).join(", ");

// ───────────────────────── Edit ─────────────────────────

export function LeaseEditSheet({ lease, open, onOpenChange }: { lease: LeaseSummary; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [v, setV] = useState({
    endDate: lease.endDate ?? "",
    // An older lease without an end date already rolls month-to-month, so it starts checked.
    continuesMonthToMonth: lease.endDate ? lease.continuesMonthToMonth : true,
    depositReceivedOn: lease.depositReceivedOn ?? "",
    paymentLinkUrl: lease.paymentLinkUrl ?? "",
    notes: lease.notes ?? "",
  });
  const [occupants, setOccupants] = useState((lease.occupants ?? []).map((o) => ({ name: o.name, relationship: o.relationship ?? "" })));
  const { submit, pending, errors } = useSubmit(() => onOpenChange(false));
  const active = lease.status === "active";
  // A unit that also takes guest stays can't roll over (D-081).
  const seasonal = lease.unit.kind === "both";
  const rolls = !seasonal && v.continuesMonthToMonth;
  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Edit Lease"
      description={`${lease.reference} · ${lease.unit.name}`}
      pending={pending}
      formError={errors.form}
      onSubmit={() =>
        submit(() =>
          updateLeaseAction(lease.id, {
            ...v,
            continuesMonthToMonth: rolls,
            depositReceivedOn: v.depositReceivedOn || undefined,
            occupants: occupants.filter((o) => o.name.trim()),
          }),
        )
      }
    >
      <p className="text-sm text-muted-foreground">
        Rent and billing terms are fixed for the lease term. To change the rent, renew the lease.
      </p>
      <Field
        id="endDate"
        label="Lease end date"
        error={errors.endDate}
        hint={
          !active
            ? "Only an active lease's end date can change."
            : !lease.endDate
              ? "This lease has no end date yet. Enter one to save. To end the lease early, use Move Out."
              : "To end the lease early, use Move Out."
        }
      >
        <Input id="endDate" type="date" value={v.endDate} min={lease.startDate} disabled={!active} onChange={(e) => setV((p) => ({ ...p, endDate: e.target.value }))} />
      </Field>
      <label htmlFor="continuesMonthToMonth" className="flex items-start gap-3">
        <Checkbox id="continuesMonthToMonth" checked={rolls} onCheckedChange={(c) => setV((p) => ({ ...p, continuesMonthToMonth: c === true }))} disabled={!active || seasonal} className="mt-0.5" />
              <span className="space-y-0.5">
                <span className="block text-sm font-medium">Continues month-to-month after this date</span>
                <span className="block text-xs text-muted-foreground">
                  {seasonal
                    ? "Not for a unit that also takes guest stays: the lease must end so its nights can be booked again."
                    : "Rent keeps being billed each period until someone moves out. Unchecked, the lease expires and billing stops."}
                </span>
              </span>
      </label>
      <Field id="depositReceivedOn" label="Deposit received on" optional error={errors.depositReceivedOn}>
        <DateInput id="depositReceivedOn" value={v.depositReceivedOn} onChange={(x) => setV((p) => ({ ...p, depositReceivedOn: x }))} />
      </Field>
      <Field id="paymentLinkUrl" label="Payment link" optional error={errors.paymentLinkUrl} hint="Blank uses the shared Payment page. Changing it also updates unpaid invoices that still show the old link.">
        <Input id="paymentLinkUrl" type="url" placeholder="https://" value={v.paymentLinkUrl} onChange={(e) => setV((p) => ({ ...p, paymentLinkUrl: e.target.value }))} />
      </Field>
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Other occupants</legend>
        <p className="text-xs text-muted-foreground">People who live in the unit but are not on the lease (e.g. children).</p>
        {occupants.map((o, i) => (
          <div key={i} className="flex gap-2">
            <Input
              aria-label="Occupant name"
              placeholder="Name"
              value={o.name}
              onChange={(e) => setOccupants((p) => p.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
            />
            <Input
              aria-label="Relationship"
              placeholder="Relationship"
              className="w-40"
              value={o.relationship}
              onChange={(e) => setOccupants((p) => p.map((x, j) => (j === i ? { ...x, relationship: e.target.value } : x)))}
            />
            <Button type="button" variant="ghost" size="icon" aria-label="Remove occupant" onClick={() => setOccupants((p) => p.filter((_, j) => j !== i))}>
              <Trash2 className="size-4" />
            </Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => setOccupants((p) => [...p, { name: "", relationship: "" }])}>
          <Plus className="size-4" /> Add occupant
        </Button>
      </fieldset>
      <Field id="notes" label="Notes" optional error={errors.notes}>
        <Textarea id="notes" rows={3} value={v.notes} onChange={(e) => setV((p) => ({ ...p, notes: e.target.value }))} />
      </Field>
    </FormSheet>
  );
}

// ───────────────────────── Renew ─────────────────────────

// Adapted from OpenKOS (Apache-2.0): RenewLeaseSheet.
export function RenewLeaseSheet({ lease, open, onOpenChange }: { lease: LeaseSummary; open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const [v, setV] = useState({ rent: centsToInput(lease.rentCents), extensionValue: "1", extensionUnit: "years", confirmedOutstanding: false });
  const { submit, pending, errors } = useSubmit((r) => {
    onOpenChange(false);
    if (r.values?.id) router.push(`/lt/leases/${r.values.id}`);
  });
  const newStart = lease.endDate ? addDays(lease.endDate, 1) : null;
  const n = Number(v.extensionValue);
  const newEnd = newStart && n > 0 ? addDays(addMonths(newStart, v.extensionUnit === "years" ? n * 12 : n), -1) : null;
  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Renew Lease"
      description={`${tenantNames(lease)} · ${lease.unit.name}`}
      pending={pending}
      submitLabel="Renew Lease"
      formError={errors.form}
      onSubmit={() => submit(() => renewLeaseAction(lease.id, v))}
    >
      {!lease.endDate ? (
        <p className="rounded-lg border bg-muted/40 p-3 text-sm">
          This lease is month-to-month (no end date), so it continues on its own. To set a fixed term, edit the lease and add an end date first.
        </p>
      ) : (
        <>
          <div className="space-y-2 rounded-lg border bg-muted/30 p-4 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Current term</span>
              <span>
                {formatISODate(lease.startDate)} – {formatISODate(lease.endDate)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Current rent</span>
              <span className="tabular-nums">{formatCents(lease.rentCents)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Deposit</span>
              <span className="tabular-nums">{formatCents(lease.depositCents)} (carried forward)</span>
            </div>
          </div>
          <Field id="rent" label="New Rent Amount" error={errors.rent}>
            <MoneyInput id="rent" value={v.rent} onChange={(rent) => setV((p) => ({ ...p, rent }))} invalid={!!errors.rent} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field id="extensionValue" label="Extension" error={errors.extensionValue}>
              <Input
                id="extensionValue"
                inputMode="numeric"
                value={v.extensionValue}
                onChange={(e) => setV((p) => ({ ...p, extensionValue: e.target.value }))}
                aria-invalid={!!errors.extensionValue}
              />
            </Field>
            <Field id="extensionUnit" label="Unit">
              <Select value={v.extensionUnit} onValueChange={(extensionUnit) => setV((p) => ({ ...p, extensionUnit }))}>
                <SelectTrigger id="extensionUnit" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="months">Months</SelectItem>
                  <SelectItem value="years">Years</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </div>
          {newStart && newEnd && (
            <p className="text-sm text-muted-foreground">
              New term: <span className="font-medium text-foreground">{formatISODate(newStart)}</span> to{" "}
              <span className="font-medium text-foreground">{formatISODate(newEnd)}</span>
            </p>
          )}
          {lease.overdueCents > 0 && (
            <div className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-900 dark:bg-amber-950/40">
              <p className="flex gap-2">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
                This lease has {formatCents(lease.overdueCents)} overdue. It stays on the old lease&apos;s invoices.
              </p>
              <label className="flex items-center gap-2">
                <Checkbox id="confirmedOutstanding" checked={v.confirmedOutstanding} onCheckedChange={(c) => setV((p) => ({ ...p, confirmedOutstanding: c === true }))} />
                I understand, renew anyway
              </label>
              <InputError message={errors.confirmedOutstanding} />
            </div>
          )}
        </>
      )}
    </FormSheet>
  );
}

// ───────────────────────── Deposit deductions (shared) ─────────────────────────

type Deduction = { reason: string; description: string; amount: string };

function DeductionsEditor({ items, onChange, depositCents, errors }: { items: Deduction[]; onChange: (d: Deduction[]) => void; depositCents: number; errors: Record<string, string> }) {
  const deducted = items.reduce((n, d) => n + (parseDollars(d.amount) ?? 0), 0);
  return (
    <div className="space-y-3">
      {items.map((d, i) => (
        <div key={i} className="grid grid-cols-[1fr_8rem_auto] gap-2">
          <Input
            id={`deductions-${i}-reason`}
            aria-label="Reason"
            placeholder="Reason (e.g. Carpet cleaning)"
            value={d.reason}
            onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, reason: e.target.value } : x)))}
            aria-invalid={!!errors[`deductions.${i}.reason`]}
          />
          <MoneyInput
            id={`deductions-${i}-amount`}
            value={d.amount}
            onChange={(amount) => onChange(items.map((x, j) => (j === i ? { ...x, amount } : x)))}
            invalid={!!errors[`deductions.${i}.amount`]}
          />
          <Button type="button" variant="ghost" size="icon" aria-label="Remove deduction" onClick={() => onChange(items.filter((_, j) => j !== i))}>
            <Trash2 className="size-4" />
          </Button>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={() => onChange([...items, { reason: "", description: "", amount: "" }])}>
        <Plus className="size-4" /> Add deduction
      </Button>
      <InputError message={errors.deductions ?? Object.entries(errors).find(([k]) => k.startsWith("deductions."))?.[1]} />
      <div className="space-y-1 rounded-lg border bg-muted/30 p-3 text-sm">
        <div className="flex justify-between">
          <span className="text-muted-foreground">Deposit held</span>
          <span className="tabular-nums">{formatCents(depositCents)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Deductions</span>
          <span className="tabular-nums">−{formatCents(deducted)}</span>
        </div>
        <div className={`flex justify-between font-medium ${deducted > depositCents ? "text-red-600" : ""}`}>
          <span>Refund to tenant</span>
          <span className="tabular-nums">{formatCents(depositCents - deducted)}</span>
        </div>
      </div>
    </div>
  );
}

// ───────────────────────── Move out / move to another unit ─────────────────────────

// Adapted from OpenKOS (Apache-2.0): MoveOutSheet and MoveUnitSheet.
export function MoveOutSheet({
  lease,
  open,
  onOpenChange,
  today,
  units,
  mode = "move_out",
}: {
  lease: LeaseSummary;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  today: string;
  units?: LeasableUnit[];
  mode?: "move_out" | "transfer";
}) {
  const router = useRouter();
  const transfer = mode === "transfer";
  const [v, setV] = useState({ moveOutDate: today < lease.startDate ? lease.startDate : today, reason: transfer ? "voluntary_move" : "end_of_contract", notes: "" });
  const [targetUnitId, setTargetUnitId] = useState("");
  const [targetRent, setTargetRent] = useState("");
  const [settle, setSettle] = useState(false);
  const [deductions, setDeductions] = useState<Deduction[]>([]);
  const { submit, pending, errors } = useSubmit((r) => {
    onOpenChange(false);
    if (r.values?.id) router.push(`/lt/leases/${r.values.id}`);
  });
  const targets = (units ?? []).filter((u) => u.id !== lease.unit.id);
  const target = targets.find((u) => u.id === targetUnitId);
  const groups = [...new Set(targets.map((u) => u.propertyName))];

  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      wide={settle}
      title={transfer ? "Move to Another Unit" : "Move Out"}
      description={`${tenantNames(lease)} · ${lease.property.name}, ${lease.unit.name}`}
      pending={pending}
      submitLabel={transfer ? "Move Tenant" : "Record Move-Out"}
      destructive={!transfer}
      formError={errors.form}
      onSubmit={() =>
        submit(() =>
          moveOutLeaseAction(lease.id, {
            ...v,
            notes: v.notes || undefined,
            ...(transfer ? { targetUnitId, targetRent: targetRent || undefined } : {}),
            ...(settle && !transfer ? { settlement: { settledOn: v.moveOutDate, deductions } } : {}),
          }),
        )
      }
    >
      <p className="text-sm text-muted-foreground">
        The lease ends on the move-out date. Unpaid invoices for periods after that date are voided. Paid and current invoices stay as they are; add a credit
        on an invoice if you want to refund unused days.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="moveOutDate" label="Move-out date" error={errors.moveOutDate}>
          <DateInput id="moveOutDate" value={v.moveOutDate} min={lease.startDate} onChange={(moveOutDate) => setV((p) => ({ ...p, moveOutDate }))} invalid={!!errors.moveOutDate} />
        </Field>
        {!transfer && (
          <Field id="reason" label="Reason" error={errors.reason}>
            <Select value={v.reason} onValueChange={(reason) => setV((p) => ({ ...p, reason }))}>
              <SelectTrigger id="reason" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MOVE_OUT_REASONS.map((r) => (
                  <SelectItem key={r.value} value={r.value}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}
      </div>

      {transfer && (
        <section className="space-y-4">
          <SectionTitle>New unit</SectionTitle>
          <Field id="targetUnitId" label="Move to" error={errors.targetUnitId}>
            <Select value={targetUnitId} onValueChange={setTargetUnitId}>
              <SelectTrigger id="targetUnitId" className="w-full" aria-invalid={!!errors.targetUnitId}>
                <SelectValue placeholder="Choose a unit" />
              </SelectTrigger>
              <SelectContent>
                {groups.map((g) => (
                  <SelectGroup key={g}>
                    <SelectLabel>{g}</SelectLabel>
                    {targets
                      .filter((u) => u.propertyName === g)
                      .map((u) => (
                        <SelectItem key={u.id} value={u.id}>
                          {u.name}
                          {u.hasActiveLease ? " · join current lease" : " · vacant"}
                        </SelectItem>
                      ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {target && !target.hasActiveLease && (
            <Field id="targetRent" label="Rent for the new unit" optional error={errors.targetRent} hint={`Leave empty to keep ${formatCents(lease.rentCents)}.`}>
              <MoneyInput id="targetRent" value={targetRent} onChange={setTargetRent} placeholder={centsToInput(target.rate?.amountCents ?? lease.rentCents)} />
            </Field>
          )}
          {target && (
            <p className="text-xs text-muted-foreground">
              {target.hasActiveLease
                ? "The tenants join the unit's current lease as co-tenants."
                : "A new lease starts the day after the move-out (or after the last period already billed, so no day is billed twice). The deposit moves with the tenants."}
            </p>
          )}
        </section>
      )}

      {!transfer && lease.depositCents > 0 && (
        <section className="space-y-3">
          <label className="flex items-center gap-2 text-sm font-medium">
            <Checkbox checked={settle} onCheckedChange={(c) => setSettle(c === true)} />
            Start the deposit settlement now
          </label>
          {settle ? (
            <DeductionsEditor items={deductions} onChange={setDeductions} depositCents={lease.depositCents} errors={prefixed(errors, "settlement.")} />
          ) : (
            <p className="text-xs text-muted-foreground">You can also settle the {formatCents(lease.depositCents)} deposit later from the lease page.</p>
          )}
        </section>
      )}

      <Field id="notes" label="Notes" optional error={errors.notes}>
        <Textarea id="notes" rows={2} value={v.notes} onChange={(e) => setV((p) => ({ ...p, notes: e.target.value }))} />
      </Field>
    </FormSheet>
  );
}

function prefixed(errors: Record<string, string>, prefix: string) {
  return Object.fromEntries(Object.entries(errors).filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k.slice(prefix.length), v]));
}

// ───────────────────────── Deposit settlement ─────────────────────────

export type SettlementValue = {
  status: string;
  settledOn: string | null;
  refundReference: string | null;
  notes: string | null;
  deductions: { reason: string; description: string | null; amountCents: number }[];
} | null;

// Adapted from OpenKOS (Apache-2.0): deposit settlement on a terminated lease.
export function DepositSettlementSheet({
  lease,
  settlement,
  open,
  onOpenChange,
  today,
}: {
  lease: LeaseSummary;
  settlement: SettlementValue;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  today: string;
}) {
  const [settledOn, setSettledOn] = useState(settlement?.settledOn ?? today);
  const [refundReference, setRefundReference] = useState(settlement?.refundReference ?? "");
  const [notes, setNotes] = useState(settlement?.notes ?? "");
  const [deductions, setDeductions] = useState<Deduction[]>(
    (settlement?.deductions ?? []).map((d) => ({ reason: d.reason, description: d.description ?? "", amount: centsToInput(d.amountCents) })),
  );
  const [finalize, setFinalize] = useState(false);
  const { submit, pending, errors } = useSubmit(() => onOpenChange(false));
  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      wide
      title="Deposit Settlement"
      description={`${lease.reference} · ${tenantNames(lease)}`}
      pending={pending}
      submitLabel={finalize ? "Settle Deposit" : "Save Draft"}
      formError={errors.form}
      onSubmit={() => submit(() => settleDepositAction(lease.id, { settledOn, refundReference, notes, deductions, finalize }))}
    >
      <p className="text-sm text-muted-foreground">
        List each deduction from the deposit. Pennsylvania and New Jersey require an itemized list of deductions sent to the tenant within 30 days of
        move-out.
      </p>
      <DeductionsEditor items={deductions} onChange={setDeductions} depositCents={lease.depositCents} errors={errors} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="settledOn" label="Settlement date" error={errors.settledOn}>
          <DateInput id="settledOn" value={settledOn} onChange={setSettledOn} invalid={!!errors.settledOn} />
        </Field>
        <Field id="refundReference" label="Refund reference" optional error={errors.refundReference} hint="e.g. check number">
          <Input id="refundReference" value={refundReference} onChange={(e) => setRefundReference(e.target.value)} />
        </Field>
      </div>
      <Field id="notes" label="Notes" optional error={errors.notes}>
        <Textarea id="notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      <div className="flex items-start gap-3 rounded-lg border p-3">
        <Checkbox id="finalize" checked={finalize} onCheckedChange={(c) => setFinalize(c === true)} />
        <div className="space-y-1">
          <Label htmlFor="finalize">Mark as settled</Label>
          <p className="text-xs text-muted-foreground">A settled deposit can no longer be changed. Leave unchecked to save a draft.</p>
        </div>
      </div>
    </FormSheet>
  );
}
