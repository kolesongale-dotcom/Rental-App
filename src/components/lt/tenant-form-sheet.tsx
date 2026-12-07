"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { saveTenantAction } from "@/app/(staff)/lt/actions";
import { DateInput, Field, FormSheet, SectionTitle, useSubmit } from "./form";

export type TenantFormValue = {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  dateOfBirth: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  notes: string | null;
  isActive: boolean;
};

// Adapted from OpenKOS (Apache-2.0): TenantFormSheet, with U.S. fields (no ID card).
export function TenantFormSheet({
  tenant,
  open,
  onOpenChange,
  openAfterCreate = true,
}: {
  tenant: TenantFormValue | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  openAfterCreate?: boolean;
}) {
  const router = useRouter();
  const [v, setV] = useState({
    firstName: tenant?.firstName ?? "",
    lastName: tenant?.lastName ?? "",
    email: tenant?.email ?? "",
    phone: tenant?.phone ?? "",
    dateOfBirth: tenant?.dateOfBirth ?? "",
    emergencyContactName: tenant?.emergencyContactName ?? "",
    emergencyContactPhone: tenant?.emergencyContactPhone ?? "",
    notes: tenant?.notes ?? "",
    isActive: tenant?.isActive ?? true,
  });
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((p) => ({ ...p, [k]: e.target.value }));
  const { submit, pending, errors } = useSubmit((r) => {
    onOpenChange(false);
    if (!tenant && openAfterCreate && r.values?.id) router.push(`/lt/tenants/${r.values.id}`);
  });
  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title={tenant ? "Edit Tenant" : "Add Tenant"}
      description={tenant ? "Update contact details" : "Add a person who rents or will rent from you"}
      pending={pending}
      submitLabel={tenant ? "Save" : "Add Tenant"}
      formError={errors.form}
      onSubmit={() => submit(() => saveTenantAction(tenant?.id ?? null, v))}
    >
      <section className="space-y-4">
        <SectionTitle>Contact</SectionTitle>
        <div className="grid grid-cols-2 gap-3">
          <Field id="firstName" label="First name" error={errors.firstName}>
            <Input id="firstName" value={v.firstName} onChange={set("firstName")} autoComplete="off" aria-invalid={!!errors.firstName} />
          </Field>
          <Field id="lastName" label="Last name" error={errors.lastName}>
            <Input id="lastName" value={v.lastName} onChange={set("lastName")} autoComplete="off" aria-invalid={!!errors.lastName} />
          </Field>
        </div>
        <Field id="phone" label="Phone" optional error={errors.phone}>
          <Input id="phone" type="tel" value={v.phone} onChange={set("phone")} placeholder="(215) 555-0100" autoComplete="off" aria-invalid={!!errors.phone} />
        </Field>
        <Field id="email" label="Email" optional error={errors.email} hint="Needed later to invite them to the tenant portal and send reminders.">
          <Input id="email" type="email" value={v.email} onChange={set("email")} autoComplete="off" aria-invalid={!!errors.email} />
        </Field>
        <Field id="dateOfBirth" label="Date of birth" optional error={errors.dateOfBirth}>
          <DateInput id="dateOfBirth" value={v.dateOfBirth} onChange={(dateOfBirth) => setV((p) => ({ ...p, dateOfBirth }))} />
        </Field>
      </section>
      <section className="space-y-4">
        <SectionTitle>Emergency contact</SectionTitle>
        <div className="grid grid-cols-2 gap-3">
          <Field id="emergencyContactName" label="Name" optional error={errors.emergencyContactName}>
            <Input id="emergencyContactName" value={v.emergencyContactName} onChange={set("emergencyContactName")} autoComplete="off" />
          </Field>
          <Field id="emergencyContactPhone" label="Phone" optional error={errors.emergencyContactPhone}>
            <Input id="emergencyContactPhone" type="tel" value={v.emergencyContactPhone} onChange={set("emergencyContactPhone")} autoComplete="off" aria-invalid={!!errors.emergencyContactPhone} />
          </Field>
        </div>
      </section>
      <Field id="notes" label="Notes" optional error={errors.notes}>
        <Textarea id="notes" rows={3} value={v.notes} onChange={set("notes")} />
      </Field>
      {tenant && (
        <div className="flex items-start justify-between gap-4 rounded-lg border p-3">
          <div className="space-y-1">
            <Label htmlFor="isActive">Active</Label>
            <p className="text-xs text-muted-foreground">Inactive tenants are hidden when assigning a unit.</p>
          </div>
          <Switch id="isActive" checked={v.isActive} onCheckedChange={(isActive) => setV((p) => ({ ...p, isActive }))} />
        </div>
      )}
    </FormSheet>
  );
}
