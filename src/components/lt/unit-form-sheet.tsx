"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { saveUnitAction } from "@/app/(staff)/lt/actions";
import { Field, FormSheet, useSubmit } from "./form";

export type UnitFormValue = {
  id: string;
  name: string;
  kind: string;
  /** False when the unit has leases/rates (long-term) or a listing/reservations (short-term). */
  canChangeKind: boolean;
  /** The types this unit may switch to (its own included). */
  kindChoices: readonly string[];
  floorLabel: string | null;
  capacity: number | null;
  bedrooms: number | null;
  bathroomsHalfUnits: number | null;
  squareFeet: number | null;
  status: string;
  isWholeProperty: boolean;
  description: string | null;
  notes: string | null;
  activeLease: unknown;
};

export const UNIT_KIND_OPTIONS = [
  { value: "long_term", label: "Long-term" },
  { value: "short_term", label: "Short-term" },
  { value: "both", label: "Both" },
];

export const UNIT_STATUS_OPTIONS = [
  { value: "available", label: "Available" },
  { value: "occupied", label: "Occupied" },
  { value: "maintenance", label: "Maintenance" },
  { value: "unavailable", label: "Unavailable" },
];

const s = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));

// Adapted from OpenKOS (Apache-2.0): UnitFormSheet. Occupancy follows leases, so
// "Occupied" can't be picked by hand and a leased unit can only go to Maintenance.
export function UnitFormSheet({
  propertyId,
  unit,
  open,
  onOpenChange,
}: {
  propertyId: string;
  unit: UnitFormValue | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const leased = Boolean(unit?.activeLease);
  const [v, setV] = useState({
    name: unit?.name ?? "",
    floorLabel: unit?.floorLabel ?? "",
    capacity: s(unit?.capacity),
    bedrooms: s(unit?.bedrooms),
    bathrooms: unit?.bathroomsHalfUnits != null ? String(unit.bathroomsHalfUnits / 2) : "",
    squareFeet: s(unit?.squareFeet),
    kind: unit?.kind ?? "long_term",
    status: unit?.status ?? "available",
    isWholeProperty: unit?.isWholeProperty ?? false,
    description: unit?.description ?? "",
    notes: unit?.notes ?? "",
  });
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((p) => ({ ...p, [k]: e.target.value }));
  const { submit, pending, errors } = useSubmit(() => onOpenChange(false));
  const statusOptions = UNIT_STATUS_OPTIONS.filter((o) => (leased ? o.value === "occupied" || o.value === "maintenance" : o.value !== "occupied"));

  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title={unit ? "Edit Unit" : "Add Unit"}
      description={unit ? "Update the unit's details" : "Add an apartment, room or whole home to this property"}
      pending={pending}
      submitLabel={unit ? "Save" : "Add Unit"}
      formError={errors.form}
      onSubmit={() => submit(() => saveUnitAction(propertyId, unit?.id ?? null, v))}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field id="name" label="Name" error={errors.name} hint="e.g. “Unit 2B” or “Whole house”">
          <Input id="name" value={v.name} onChange={set("name")} aria-invalid={!!errors.name} autoComplete="off" />
        </Field>
        <Field id="floorLabel" label="Floor" optional error={errors.floorLabel}>
          <Input id="floorLabel" value={v.floorLabel} onChange={set("floorLabel")} autoComplete="off" />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field id="bedrooms" label="Bedrooms" optional error={errors.bedrooms}>
          <Input id="bedrooms" inputMode="numeric" value={v.bedrooms} onChange={set("bedrooms")} aria-invalid={!!errors.bedrooms} />
        </Field>
        <Field id="bathrooms" label="Baths" optional error={errors.bathrooms}>
          <Input id="bathrooms" inputMode="decimal" value={v.bathrooms} onChange={set("bathrooms")} placeholder="1.5" aria-invalid={!!errors.bathrooms} />
        </Field>
        <Field id="squareFeet" label="Sq ft" optional error={errors.squareFeet}>
          <Input id="squareFeet" inputMode="numeric" value={v.squareFeet} onChange={set("squareFeet")} aria-invalid={!!errors.squareFeet} />
        </Field>
        <Field id="capacity" label="Max tenants" optional error={errors.capacity}>
          <Input id="capacity" inputMode="numeric" value={v.capacity} onChange={set("capacity")} aria-invalid={!!errors.capacity} />
        </Field>
      </div>
      <Field
        id="kind"
        label="Type"
        error={errors.kind}
        hint={
          unit && !unit.canChangeKind
            ? "This unit has leases and a listing or reservations, so it stays both."
            : v.kind === "both"
              ? "Leased part of the year and booked by guests the rest. Its leases need a fixed end date."
              : "Long-term units are leased to tenants. Short-term units are booked by guests."
        }
      >
        <Select value={v.kind} onValueChange={(kind) => setV((p) => ({ ...p, kind }))} disabled={!!unit && !unit.canChangeKind}>
          <SelectTrigger id="kind" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {UNIT_KIND_OPTIONS.filter((o) => !unit || unit.kindChoices.includes(o.value)).map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field id="status" label="Status" error={errors.status} hint={leased ? "This unit has an active lease. Record a move-out to free it." : undefined}>
        <Select value={v.status} onValueChange={(status) => setV((p) => ({ ...p, status }))}>
          <SelectTrigger id="status" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {statusOptions.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <div className="flex items-start justify-between gap-4 rounded-lg border p-3">
        <div className="space-y-1">
          <Label htmlFor="isWholeProperty">Whole property</Label>
          <p className="text-xs text-muted-foreground">This unit is the entire property (e.g. a single-family home). Nothing else can be booked or leased at the same time.</p>
        </div>
        <Switch id="isWholeProperty" checked={v.isWholeProperty} onCheckedChange={(c) => setV((p) => ({ ...p, isWholeProperty: c }))} />
      </div>
      <Field id="description" label="Description" optional error={errors.description}>
        <Textarea id="description" rows={3} value={v.description} onChange={set("description")} />
      </Field>
      <Field id="notes" label="Internal notes" optional error={errors.notes}>
        <Textarea id="notes" rows={2} value={v.notes} onChange={set("notes")} />
      </Field>
    </FormSheet>
  );
}
