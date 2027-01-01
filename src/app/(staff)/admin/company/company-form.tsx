"use client";

import { useState } from "react";
import { Building2, MapPin, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useSubmit } from "@/components/lt/form";
import { NativeSelect, StField, TextInput } from "@/components/st/form";
import { Section } from "@/components/st/ui";
import type { CompanyDetails } from "@/server/company-details";
import { saveCompanyAction } from "../company-actions";

type Key = keyof CompanyDetails;

export function CompanyForm({ company, states }: { company: CompanyDetails; states: string[] }) {
  const [v, setV] = useState(() => Object.fromEntries(Object.entries(company).map(([k, x]) => [k, x ?? ""])) as Record<Key, string>);
  const { submit, pending, errors } = useSubmit();
  const field = (k: Key) => ({ id: k, name: k, value: v[k], invalid: !!errors[k], onChange: (e: { target: { value: string } }) => setV((s) => ({ ...s, [k]: e.target.value })) });
  return (
    <form
      noValidate
      className="max-w-3xl space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        submit(() => saveCompanyAction(v));
      }}
    >
      <Section title="Name" icon={Building2}>
        <div className="grid gap-4 sm:grid-cols-2">
          <StField id="name" label="Company name" className="sm:col-span-2" hint="On the landing page, in the tenant portal and in emails." error={errors.name}>
            <TextInput {...field("name")} required maxLength={100} autoComplete="organization" />
          </StField>
          <StField id="legalName" label="Legal name" optional hint="For receipts and agreements, if it's different." error={errors.legalName}>
            <TextInput {...field("legalName")} maxLength={150} />
          </StField>
          <StField id="guestSiteName" label="Booking site name" optional hint="What guests see, if it's different." error={errors.guestSiteName}>
            <TextInput {...field("guestSiteName")} maxLength={100} />
          </StField>
        </div>
      </Section>
      <Section title="Contact" icon={Phone} description="Anyone can see these on the landing page, booking site and payment page. Leave one blank to hide it.">
        <div className="grid gap-4 sm:grid-cols-2">
          <StField id="phone" label="Phone" optional error={errors.phone}>
            <TextInput {...field("phone")} type="tel" maxLength={30} autoComplete="tel" placeholder="(215) 555-0142" />
          </StField>
          <StField id="email" label="Email" optional error={errors.email}>
            <TextInput {...field("email")} type="email" maxLength={254} autoComplete="email" placeholder="office@example.com" />
          </StField>
        </div>
      </Section>
      <Section title="Mailing address" icon={MapPin} description="Printed on payment receipts.">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-6">
          <StField id="address1" label="Street address" optional className="col-span-2 sm:col-span-4" error={errors.address1}>
            <TextInput {...field("address1")} maxLength={150} autoComplete="address-line1" />
          </StField>
          <StField id="address2" label="Suite" optional className="col-span-2" error={errors.address2}>
            <TextInput {...field("address2")} maxLength={100} autoComplete="address-line2" />
          </StField>
          <StField id="city" label="City" optional className="col-span-2" error={errors.city}>
            <TextInput {...field("city")} maxLength={100} autoComplete="address-level2" />
          </StField>
          <StField id="state" label="State" optional className="sm:col-span-2" error={errors.state}>
            <NativeSelect {...field("state")} autoComplete="address-level1">
              <option value="">None</option>
              {states.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </NativeSelect>
          </StField>
          <StField id="zip" label="ZIP" optional className="sm:col-span-2" error={errors.zip}>
            <TextInput {...field("zip")} inputMode="numeric" maxLength={10} autoComplete="postal-code" />
          </StField>
        </div>
      </Section>
      {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
      <Button type="submit" disabled={pending} className="max-sm:w-full">
        {pending && <Spinner />} Save Changes
      </Button>
    </form>
  );
}
