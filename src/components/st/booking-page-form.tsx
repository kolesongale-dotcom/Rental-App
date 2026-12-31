"use client";

import { useState } from "react";
import { BedDouble, Contact, FileText, ListChecks, Plus, ShieldCheck, Trash2, Wallet, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useSubmit } from "@/components/lt/form";
import { saveBookingPageAction } from "@/app/(staff)/st/actions";
import { CATALOGS, type CatalogKey, iconFor } from "@/components/stay/amenity-catalog";
import { Callout, Section } from "./ui";
import { CheckRow, DollarInput, FormActions, NativeSelect, StField, TextArea, TextInput } from "./form";
import { cn } from "@/lib/utils";
import { BED_TYPES, type BedType, type Bedroom } from "@/lib/stays/listing";

type Bed = BedType;
export type BedroomValue = Bedroom;

export type BookingPageValues = {
  subtitle: string;
  description: string;
  bedrooms: BedroomValue[];
  amenities: string[];
  activities: string[];
  features: string[];
  houseRules: string;
  additionalInfo: string;
  petsAllowed: boolean;
  checkInTime: string;
  checkOutTime: string;
  securityDeposit: string;
  petDeposit: string;
  shortStayDeposit: string;
  cancellationPolicyId: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
};

/** The unit's Booking site tab form (D-085): everything guests read about the unit. */
export function BookingPageForm({ unitId, initial, policies, live, canManage }: { unitId: string; initial: BookingPageValues; policies: { id: string; name: string; summary: string }[]; live: boolean; canManage: boolean }) {
  const [v, setV] = useState(initial);
  const set = <K extends keyof BookingPageValues>(k: K, value: BookingPageValues[K]) => setV((p) => ({ ...p, [k]: value }));
  const text = (k: keyof BookingPageValues) => (e: { target: { value: string } }) => set(k, e.target.value as never);
  const { submit, pending, errors } = useSubmit();
  const disabled = !canManage;
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit(() => saveBookingPageAction(unitId, v));
      }}
      className="space-y-6"
    >
      {errors.form && <Callout live tone="warning" title="That wasn't saved">{errors.form}</Callout>}
      <fieldset disabled={disabled} className="space-y-6">
        <Section title="What guests read" icon={FileText}>
          <div className="grid gap-4">
            <StField id="subtitle" label="Headline" optional error={errors.subtitle} hint="A short line under the unit name, e.g. “Dogs welcome · 1.5 blocks to the beach”.">
              <TextInput id="subtitle" value={v.subtitle} onChange={text("subtitle")} maxLength={160} invalid={!!errors.subtitle} />
            </StField>
            <StField id="description" label="Description" optional error={errors.description}>
              <TextArea id="description" rows={10} value={v.description} onChange={text("description")} maxLength={8000} invalid={!!errors.description} />
            </StField>
          </div>
        </Section>

        <Section title="Bedrooms" icon={BedDouble} description="Shown as bedroom cards on the guest page.">
          <Bedrooms value={v.bedrooms} onChange={(b) => set("bedrooms", b)} errors={errors} />
        </Section>

        <Section title="Stay details" icon={ShieldCheck}>
          <div className="grid gap-4 sm:grid-cols-6">
            <StField id="checkInTime" label="Check-in from" error={errors.checkInTime} className="sm:col-span-2">
              <TextInput id="checkInTime" type="time" value={v.checkInTime} onChange={text("checkInTime")} invalid={!!errors.checkInTime} />
            </StField>
            <StField id="checkOutTime" label="Check-out by" error={errors.checkOutTime} className="sm:col-span-2">
              <TextInput id="checkOutTime" type="time" value={v.checkOutTime} onChange={text("checkOutTime")} invalid={!!errors.checkOutTime} />
            </StField>
            <div className="flex items-end sm:col-span-2">
              <CheckRow id="petsAllowed" label="Pets allowed" checked={v.petsAllowed} onChange={(c) => set("petsAllowed", c)} />
            </div>
            <StField id="cancellationPolicyId" label="Cancellation policy" optional error={errors.cancellationPolicyId} hint={policies.find((p) => p.id === v.cancellationPolicyId)?.summary} className="sm:col-span-6">
              <NativeSelect id="cancellationPolicyId" value={v.cancellationPolicyId} onChange={text("cancellationPolicyId")}>
                <option value="">None yet</option>
                {policies.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </NativeSelect>
            </StField>
            <StField id="houseRules" label="House rules" optional error={errors.houseRules} hint="One per line. Guests agree to these when they send a request." className="sm:col-span-3">
              <TextArea id="houseRules" rows={6} value={v.houseRules} onChange={text("houseRules")} />
            </StField>
            <StField id="additionalInfo" label="Additional information" optional error={errors.additionalInfo} hint="e.g. off-season check-in times, age rules." className="sm:col-span-3">
              <TextArea id="additionalInfo" rows={6} value={v.additionalInfo} onChange={text("additionalInfo")} maxLength={3000} />
            </StField>
          </div>
        </Section>

        <Section title="Refundable security deposit" icon={Wallet} description="Leave “with pets” or “short stays” blank to use the standard amount.">
          <div className="grid gap-4 sm:grid-cols-3">
            <StField id="securityDeposit" label="Standard" optional error={errors.securityDeposit}>
              <DollarInput id="securityDeposit" value={v.securityDeposit} onChange={text("securityDeposit")} invalid={!!errors.securityDeposit} />
            </StField>
            <StField id="petDeposit" label="With pets" optional error={errors.petDeposit}>
              <DollarInput id="petDeposit" value={v.petDeposit} onChange={text("petDeposit")} invalid={!!errors.petDeposit} />
            </StField>
            <StField id="shortStayDeposit" label="Stays under a week" optional error={errors.shortStayDeposit}>
              <DollarInput id="shortStayDeposit" value={v.shortStayDeposit} onChange={text("shortStayDeposit")} invalid={!!errors.shortStayDeposit} />
            </StField>
          </div>
        </Section>

        {(["amenities", "features", "activities"] as const).map((k) => (
          <Section key={k} title={k === "amenities" ? "Amenities" : k === "features" ? "Features" : "Activities nearby"} icon={ListChecks} count={v[k].length}>
            <CatalogPicker kind={k} value={v[k]} onChange={(x) => set(k, x)} />
          </Section>
        ))}

        <Section title="Contact box" icon={Contact} description="Shown to guests next to the calendar. Leave any of these blank to keep it off the page.">
          <div className="grid gap-4 sm:grid-cols-3">
            <StField id="contactName" label="Name" optional error={errors.contactName}>
              <TextInput id="contactName" value={v.contactName} onChange={text("contactName")} maxLength={80} autoComplete="off" />
            </StField>
            <StField id="contactEmail" label="Email" optional error={errors.contactEmail}>
              <TextInput id="contactEmail" type="email" value={v.contactEmail} onChange={text("contactEmail")} maxLength={160} autoComplete="off" invalid={!!errors.contactEmail} />
            </StField>
            <StField id="contactPhone" label="Phone" optional error={errors.contactPhone}>
              <TextInput id="contactPhone" type="tel" value={v.contactPhone} onChange={text("contactPhone")} maxLength={30} autoComplete="off" />
            </StField>
          </div>
        </Section>
      </fieldset>

      {canManage && (
        <FormActions className="sticky bottom-(--bottombar-h) z-10 bg-background pb-4">
          <Button type="submit" disabled={pending}>
            {pending && <Spinner />}
            Save Booking Page
          </Button>
          {live && <span className="text-xs text-muted-foreground">This unit is on the booking site, so changes show to guests right away.</span>}
        </FormActions>
      )}
    </form>
  );
}

function Bedrooms({ value, onChange, errors }: { value: BedroomValue[]; onChange: (b: BedroomValue[]) => void; errors: Record<string, string> }) {
  const update = (i: number, b: BedroomValue) => onChange(value.map((x, j) => (j === i ? b : x)));
  return (
    <div className="space-y-3">
      {value.length === 0 && <p className="text-sm text-muted-foreground">No bedrooms listed yet.</p>}
      <ul className="grid gap-3 sm:grid-cols-2">
        {value.map((b, i) => (
          <li key={i} className="rounded-lg border p-3">
            <div className="flex items-center gap-2">
              <TextInput id={`bedrooms-${i}-name`} aria-label="Bedroom name" value={b.name} onChange={(e) => update(i, { ...b, name: e.target.value })} maxLength={40} invalid={!!errors[`bedrooms.${i}.name`]} />
              <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${b.name || "bedroom"}`} onClick={() => onChange(value.filter((_, j) => j !== i))}>
                <Trash2 aria-hidden />
              </Button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {b.beds.map((bed, k) => (
                <span key={k} className="inline-flex items-center gap-1 rounded-md border bg-muted/40 px-2 py-0.5 text-xs">
                  {bed}
                  <button type="button" aria-label={`Remove ${bed}`} className="rounded hover:text-destructive" onClick={() => update(i, { ...b, beds: b.beds.filter((_, m) => m !== k) })}>
                    <X className="size-3" aria-hidden />
                  </button>
                </span>
              ))}
              {b.beds.length < 6 && (
                <NativeSelect
                  aria-label={`Add a bed to ${b.name || "this bedroom"}`}
                  value=""
                  onChange={(e) => e.target.value && update(i, { ...b, beds: [...b.beds, e.target.value as Bed] })}
                  className="h-7 w-auto text-xs"
                >
                  <option value="">+ Add bed</option>
                  {BED_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </div>
            {(errors[`bedrooms.${i}.name`] || errors[`bedrooms.${i}.beds`]) && <p className="mt-1 text-xs text-destructive">{errors[`bedrooms.${i}.name`] ?? errors[`bedrooms.${i}.beds`]}</p>}
          </li>
        ))}
      </ul>
      {value.length < 12 && (
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...value, { name: `Bedroom ${value.length + 1}`, beds: ["Queen"] }])}>
          <Plus aria-hidden /> Add bedroom
        </Button>
      )}
    </div>
  );
}

function CatalogPicker({ kind, value, onChange }: { kind: CatalogKey; value: string[]; onChange: (v: string[]) => void }) {
  const [custom, setCustom] = useState("");
  const catalog = Object.keys(CATALOGS[kind]);
  const extras = value.filter((x) => !catalog.includes(x));
  const toggle = (label: string) => onChange(value.includes(label) ? value.filter((x) => x !== label) : [...value, label]);
  const add = () => {
    const t = custom.trim().slice(0, 80);
    if (t && !value.includes(t)) onChange([...value, t]);
    setCustom("");
  };
  return (
    <div className="space-y-3">
      <ul className="grid grid-cols-2 gap-1 sm:grid-cols-3 lg:grid-cols-4">
        {[...catalog, ...extras].map((label) => {
          const Icon = iconFor(kind, label);
          const on = value.includes(label);
          return (
            <li key={label}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => toggle(label)}
                className={cn("flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-xs transition-colors max-md:min-h-11", on ? "border-primary bg-primary/10 font-medium" : "border-transparent text-muted-foreground hover:bg-muted")}
              >
                <Icon className="size-4 shrink-0" aria-hidden />
                <span className="min-w-0 truncate">{label}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="flex max-w-sm gap-2">
        <TextInput
          aria-label={`Add your own ${kind === "activities" ? "activity" : kind === "features" ? "feature" : "amenity"}`}
          placeholder="Add your own"
          value={custom}
          maxLength={80}
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
        <Button type="button" variant="outline" size="sm" onClick={add} disabled={!custom.trim()}>
          Add
        </Button>
      </div>
    </div>
  );
}
