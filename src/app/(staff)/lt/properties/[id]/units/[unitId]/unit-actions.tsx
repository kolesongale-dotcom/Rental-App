"use client";

import { useState } from "react";
import { DollarSign, Pencil, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DateInput, Field, FormSheet, MoneyInput, useSubmit } from "@/components/lt/form";
import { UnitFormSheet } from "@/components/lt/unit-form-sheet";
import { LeaseFormSheet } from "@/components/lt/lease-form-sheet";
import { centsToInput } from "@/lib/money";
import type { LeasableUnit, UnitView } from "@/server/portfolio";
import type { AssignableTenant } from "@/server/lt/tenants";
import { setUnitRateAction } from "../../../../actions";
import { takesLeases } from "@/components/lt/lease-format";

// Adapted from OpenKOS (Apache-2.0): unit rates (asking rent with history).
function RateSheet({ propertyId, unit, today, open, onOpenChange }: { propertyId: string; unit: UnitView; today: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [v, setV] = useState({
    amount: unit.rate ? centsToInput(unit.rate.amountCents) : "",
    interval: unit.rate?.interval ?? "month",
    intervalCount: String(unit.rate?.intervalCount ?? 1),
    effectiveFrom: today,
    note: "",
  });
  const { submit, pending, errors } = useSubmit(() => onOpenChange(false));
  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Set Asking Rent"
      description={`${unit.name}. Existing leases keep their own rent.`}
      pending={pending}
      formError={errors.form}
      onSubmit={() => submit(() => setUnitRateAction(propertyId, unit.id, v))}
    >
      <div className="grid grid-cols-3 gap-3">
        <Field id="amount" label="Rent" error={errors.amount}>
          <MoneyInput id="amount" value={v.amount} onChange={(amount) => setV((p) => ({ ...p, amount }))} invalid={!!errors.amount} />
        </Field>
        <Field id="intervalCount" label="Every" error={errors.intervalCount}>
          <Select value={v.intervalCount} onValueChange={(intervalCount) => setV((p) => ({ ...p, intervalCount }))}>
            <SelectTrigger id="intervalCount" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[1, 2, 3, 4, 6, 12].map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field id="interval" label="Period" error={errors.interval}>
          <Select value={v.interval} onValueChange={(interval) => setV((p) => ({ ...p, interval: interval as typeof v.interval }))}>
            <SelectTrigger id="interval" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="month">Month</SelectItem>
              <SelectItem value="week">Week</SelectItem>
              <SelectItem value="year">Year</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      </div>
      <Field id="effectiveFrom" label="Effective from" error={errors.effectiveFrom} hint="The previous rate ends the day before.">
        <DateInput id="effectiveFrom" value={v.effectiveFrom} onChange={(effectiveFrom) => setV((p) => ({ ...p, effectiveFrom }))} invalid={!!errors.effectiveFrom} />
      </Field>
      <Field id="note" label="Note" optional error={errors.note}>
        <Input id="note" value={v.note} onChange={(e) => setV((p) => ({ ...p, note: e.target.value }))} />
      </Field>
    </FormSheet>
  );
}

export function UnitActions({
  propertyId,
  unit,
  can,
  units,
  tenants,
  today,
}: {
  propertyId: string;
  unit: UnitView;
  can: { update: boolean; assign: boolean };
  units: LeasableUnit[];
  tenants: AssignableTenant[];
  today: string;
}) {
  const [open, setOpen] = useState<"edit" | "rate" | "assign" | null>(null);
  const close = (o: boolean) => !o && setOpen(null);
  const full = unit.capacity !== null && (unit.activeLease?.tenants.length ?? 0) >= unit.capacity;
  const assignable = can.assign && (unit.status === "available" || unit.status === "occupied") && !full;
  return (
    <>
      {assignable && (
        <Button onClick={() => setOpen("assign")}>
          <UserPlus className="size-4" /> {unit.activeLease ? "Add Co-tenant" : "Assign Tenant"}
        </Button>
      )}
      {can.update && takesLeases(unit.kind) && (
        <Button variant="outline" onClick={() => setOpen("rate")}>
          <DollarSign className="size-4" /> Asking Rent
        </Button>
      )}
      {can.update && (
        <Button variant="outline" onClick={() => setOpen("edit")}>
          <Pencil className="size-4" /> Edit
        </Button>
      )}
      {open === "edit" && <UnitFormSheet propertyId={propertyId} unit={unit} open onOpenChange={close} />}
      {open === "rate" && <RateSheet propertyId={propertyId} unit={unit} today={today} open onOpenChange={close} />}
      {open === "assign" && <LeaseFormSheet open onOpenChange={close} units={units} tenants={tenants} unitId={unit.id} today={today} />}
    </>
  );
}
