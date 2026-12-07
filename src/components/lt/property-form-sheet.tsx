"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { savePropertyAction } from "@/app/(staff)/lt/actions";
import { Field, FormSheet, useSubmit } from "./form";

export type PropertyFormValue = {
  id: string;
  name: string;
  type: string;
  address1: string;
  address2: string | null;
  city: string;
  state: string;
  zip: string;
  phone: string | null;
  notes: string | null;
};

export const PROPERTY_TYPE_OPTIONS = [
  { value: "single_family", label: "Single-family home" },
  { value: "duplex", label: "Duplex" },
  { value: "multifamily", label: "Multifamily" },
  { value: "condo", label: "Condo" },
  { value: "townhouse", label: "Townhouse" },
  { value: "other", label: "Other" },
];

const STATES = "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(" ");

// Adapted from OpenKOS (Apache-2.0): PropertyFormSheet, with U.S. address fields.
export function PropertyFormSheet({ property, open, onOpenChange }: { property: PropertyFormValue | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const [v, setV] = useState({
    name: property?.name ?? "",
    type: property?.type ?? "single_family",
    address1: property?.address1 ?? "",
    address2: property?.address2 ?? "",
    city: property?.city ?? "",
    state: property?.state ?? "PA",
    zip: property?.zip ?? "",
    phone: property?.phone ?? "",
    notes: property?.notes ?? "",
  });
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((p) => ({ ...p, [k]: e.target.value }));
  const { submit, pending, errors } = useSubmit((r) => {
    onOpenChange(false);
    if (!property && r.values?.id) router.push(`/lt/properties/${r.values.id}`);
  });

  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title={property ? "Edit Property" : "Add Property"}
      description={property ? "Update the property's details" : "Add a building or home you rent out"}
      pending={pending}
      submitLabel={property ? "Save" : "Add Property"}
      formError={errors.form}
      onSubmit={() => submit(() => savePropertyAction(property?.id ?? null, v))}
    >
      <Field id="name" label="Name" error={errors.name} hint="What you call it, e.g. “Maple Street Duplex”">
        <Input id="name" value={v.name} onChange={set("name")} aria-invalid={!!errors.name} autoComplete="off" />
      </Field>
      <Field id="type" label="Type" error={errors.type}>
        <Select value={v.type} onValueChange={(type) => setV((p) => ({ ...p, type }))}>
          <SelectTrigger id="type" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PROPERTY_TYPE_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field id="address1" label="Street address" error={errors.address1}>
        <Input id="address1" value={v.address1} onChange={set("address1")} autoComplete="address-line1" aria-invalid={!!errors.address1} />
      </Field>
      <Field id="address2" label="Apt, suite, etc." optional error={errors.address2}>
        <Input id="address2" value={v.address2} onChange={set("address2")} autoComplete="address-line2" />
      </Field>
      <div className="grid grid-cols-6 gap-3">
        <Field id="city" label="City" error={errors.city} className="col-span-6 sm:col-span-3">
          <Input id="city" value={v.city} onChange={set("city")} autoComplete="address-level2" aria-invalid={!!errors.city} />
        </Field>
        <Field id="state" label="State" error={errors.state} className="col-span-3 sm:col-span-1">
          <Select value={v.state} onValueChange={(state) => setV((p) => ({ ...p, state }))}>
            <SelectTrigger id="state" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATES.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field id="zip" label="ZIP" error={errors.zip} className="col-span-3 sm:col-span-2">
          <Input id="zip" value={v.zip} onChange={set("zip")} inputMode="numeric" autoComplete="postal-code" aria-invalid={!!errors.zip} />
        </Field>
      </div>
      <Field id="phone" label="Phone" optional error={errors.phone}>
        <Input id="phone" type="tel" value={v.phone} onChange={set("phone")} autoComplete="off" />
      </Field>
      <Field id="notes" label="Notes" optional error={errors.notes}>
        <Textarea id="notes" rows={3} value={v.notes} onChange={set("notes")} />
      </Field>
    </FormSheet>
  );
}
