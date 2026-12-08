"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { KeyRound, ListChecks, Type, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useSubmit } from "@/components/lt/form";
import { saveListingAction } from "@/app/(staff)/st/actions";
import { Callout, Section } from "./ui";
import { DollarInput, FormActions, NativeSelect, StField, TextArea, TextInput } from "./form";

export type ListingFormValues = {
  unitId: string;
  title: string;
  slug: string;
  subtitle: string;
  description: string;
  bookingMode: "instant" | "request";
  baseNightly: string;
  securityDeposit: string;
  minStay: string;
  maxStay: string;
  advanceNoticeHours: string;
  bookingWindowDays: string;
  checkInTime: string;
  checkOutTime: string;
  houseRules: string;
  amenities: string;
  paymentLinkUrl: string;
  paymentDueHours: string;
  releaseUnpaidDays: string;
  cancellationPolicyId: string;
};

export const EMPTY_LISTING: ListingFormValues = {
  unitId: "",
  title: "",
  slug: "",
  subtitle: "",
  description: "",
  bookingMode: "instant",
  baseNightly: "",
  securityDeposit: "",
  minStay: "2",
  maxStay: "",
  advanceNoticeHours: "24",
  bookingWindowDays: "365",
  checkInTime: "16:00",
  checkOutTime: "10:00",
  houseRules: "No smoking\nNo parties or events\nQuiet hours 10 p.m. to 8 a.m.",
  amenities: "Wi-Fi\nKitchen\nFree parking",
  paymentLinkUrl: "",
  paymentDueHours: "48",
  releaseUnpaidDays: "2",
  cancellationPolicyId: "",
};

/** Full-page listing form (Openfront creates and edits listings on their own pages). */
export function ListingForm({
  listingId,
  initial,
  units,
  policies,
  live,
}: {
  listingId: string | null;
  initial: ListingFormValues;
  units: { id: string; label: string; taken: boolean }[];
  policies: { id: string; name: string; summary: string }[];
  live?: boolean;
}) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const set = <K extends keyof ListingFormValues>(k: K) => (e: { target: { value: string } }) => setV((p) => ({ ...p, [k]: e.target.value }));
  const { submit, pending, errors } = useSubmit((r) => router.push(`/st/listings/${r.values?.id ?? listingId}`));
  const cancelHref = listingId ? `/st/listings/${listingId}` : "/st/listings";
  const free = units.filter((u) => !u.taken || u.id === initial.unitId);
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit(() => saveListingAction(listingId, v));
      }}
      className="space-y-6"
    >
      {live && <Callout tone="info" title="This listing is live">Saved changes show to guests right away.</Callout>}
      {errors.form && <Callout live tone="warning" title="That wasn't saved">{errors.form}</Callout>}

      <Section title="Unit and title" icon={Type}>
        <div className="grid gap-4 sm:grid-cols-2">
          <StField id="unitId" label="Unit" error={errors.unitId} hint={listingId ? "A listing stays on its unit." : "Short-term units without a listing."} className="sm:col-span-2">
            <NativeSelect id="unitId" value={v.unitId} onChange={set("unitId")} disabled={!!listingId} invalid={!!errors.unitId}>
              <option value="" disabled>
                Choose a unit
              </option>
              {free.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.label}
                </option>
              ))}
            </NativeSelect>
          </StField>
          <StField id="title" label="Title" error={errors.title} className="sm:col-span-2">
            <TextInput id="title" value={v.title} onChange={set("title")} maxLength={120} placeholder="e.g. Bayside Cottage with Porch" invalid={!!errors.title} />
          </StField>
          <StField id="subtitle" label="Subtitle" optional error={errors.subtitle}>
            <TextInput id="subtitle" value={v.subtitle} onChange={set("subtitle")} maxLength={160} placeholder="Two blocks from the beach" />
          </StField>
          <StField id="slug" label="Web address" optional error={errors.slug} hint="Lowercase letters, numbers and dashes. Made from the title if blank.">
            <TextInput id="slug" value={v.slug} onChange={set("slug")} maxLength={80} className="font-mono" invalid={!!errors.slug} />
          </StField>
          <StField id="description" label="Description" optional error={errors.description} hint="What guests read on the listing page: the space, the area, who it suits." className="sm:col-span-2">
            <TextArea id="description" rows={7} value={v.description} onChange={set("description")} maxLength={5000} />
          </StField>
        </div>
      </Section>

      <Section title="Price and booking rules" icon={KeyRound} description="An active rate plan's price and stay rules replace these.">
        <div className="grid gap-4 sm:grid-cols-6">
          <StField id="baseNightly" label="Nightly rate" error={errors.baseNightly} className="sm:col-span-3">
            <DollarInput id="baseNightly" value={v.baseNightly} onChange={set("baseNightly")} suffix="per night" invalid={!!errors.baseNightly} />
          </StField>
          <StField id="securityDeposit" label="Security deposit" optional error={errors.securityDeposit} hint="Blank for none." className="sm:col-span-3">
            <DollarInput id="securityDeposit" value={v.securityDeposit} onChange={set("securityDeposit")} invalid={!!errors.securityDeposit} />
          </StField>
          <StField id="bookingMode" label="Booking" error={errors.bookingMode} className="sm:col-span-2">
            <NativeSelect id="bookingMode" value={v.bookingMode} onChange={set("bookingMode")}>
              <option value="instant">Instant book</option>
              <option value="request">Request to book</option>
            </NativeSelect>
          </StField>
          <StField id="minStay" label="Minimum stay" error={errors.minStay} hint="Nights." className="sm:col-span-2">
            <TextInput id="minStay" type="number" min={1} max={365} inputMode="numeric" value={v.minStay} onChange={set("minStay")} invalid={!!errors.minStay} />
          </StField>
          <StField id="maxStay" label="Maximum stay" optional error={errors.maxStay} hint="Nights. Blank for no limit." className="sm:col-span-2">
            <TextInput id="maxStay" type="number" min={1} max={365} inputMode="numeric" value={v.maxStay} onChange={set("maxStay")} invalid={!!errors.maxStay} />
          </StField>
          <StField id="advanceNoticeHours" label="Advance notice" error={errors.advanceNoticeHours} hint="Hours before check-in." className="sm:col-span-3">
            <TextInput id="advanceNoticeHours" type="number" min={0} max={720} inputMode="numeric" value={v.advanceNoticeHours} onChange={set("advanceNoticeHours")} invalid={!!errors.advanceNoticeHours} />
          </StField>
          <StField id="bookingWindowDays" label="Booking window" error={errors.bookingWindowDays} hint="How many days ahead guests can book." className="sm:col-span-3">
            <TextInput id="bookingWindowDays" type="number" min={1} max={730} inputMode="numeric" value={v.bookingWindowDays} onChange={set("bookingWindowDays")} invalid={!!errors.bookingWindowDays} />
          </StField>
          <StField id="checkInTime" label="Check-in from" error={errors.checkInTime} className="sm:col-span-3">
            <TextInput id="checkInTime" type="time" value={v.checkInTime} onChange={set("checkInTime")} invalid={!!errors.checkInTime} />
          </StField>
          <StField id="checkOutTime" label="Check-out by" error={errors.checkOutTime} className="sm:col-span-3">
            <TextInput id="checkOutTime" type="time" value={v.checkOutTime} onChange={set("checkOutTime")} invalid={!!errors.checkOutTime} />
          </StField>
          <StField id="cancellationPolicyId" label="Cancellation policy" optional error={errors.cancellationPolicyId} hint={policies.find((p) => p.id === v.cancellationPolicyId)?.summary ?? "Add policies on the Rates page."} className="sm:col-span-6">
            <NativeSelect id="cancellationPolicyId" value={v.cancellationPolicyId} onChange={set("cancellationPolicyId")}>
              <option value="">None yet</option>
              {policies.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </NativeSelect>
          </StField>
        </div>
      </Section>

      <Section title="Payment" icon={Wallet} description="The app doesn't take payments. Guests pay with your link and you record the payment.">
        <div className="grid gap-4 sm:grid-cols-6">
          <StField id="paymentLinkUrl" label="Payment link" optional error={errors.paymentLinkUrl} hint="A Stripe, PayPal, Venmo or other https:// link." className="sm:col-span-4">
            <TextInput id="paymentLinkUrl" type="url" inputMode="url" value={v.paymentLinkUrl} onChange={set("paymentLinkUrl")} placeholder="https://" invalid={!!errors.paymentLinkUrl} />
          </StField>
          <StField id="paymentDueHours" label="Pay within" error={errors.paymentDueHours} hint="Hours after booking." className="sm:col-span-2">
            <TextInput id="paymentDueHours" type="number" min={1} max={720} inputMode="numeric" value={v.paymentDueHours} onChange={set("paymentDueHours")} invalid={!!errors.paymentDueHours} />
          </StField>
          <StField id="releaseUnpaidDays" label="Release unpaid stays after" optional error={errors.releaseUnpaidDays} hint="Days after payment is due. If nothing is paid by then, the stay is cancelled and the dates reopen. Leave blank to decide yourself." className="sm:col-span-6">
            <TextInput id="releaseUnpaidDays" type="number" min={1} max={30} inputMode="numeric" value={v.releaseUnpaidDays} onChange={set("releaseUnpaidDays")} invalid={!!errors.releaseUnpaidDays} className="max-w-32" />
          </StField>
        </div>
      </Section>

      <Section title="House rules and amenities" icon={ListChecks} description="One per line.">
        <div className="grid gap-4 sm:grid-cols-2">
          <StField id="houseRules" label="House rules" optional error={errors.houseRules} hint="Guests accept these when they book.">
            <TextArea id="houseRules" rows={6} value={v.houseRules} onChange={set("houseRules")} />
          </StField>
          <StField id="amenities" label="Amenities" optional error={errors.amenities}>
            <TextArea id="amenities" rows={6} value={v.amenities} onChange={set("amenities")} />
          </StField>
        </div>
      </Section>

      <FormActions>
        <Button type="submit" disabled={pending}>
          {pending && <Spinner />}
          {listingId ? "Save Listing" : "Create Listing"}
        </Button>
        <Button asChild variant="ghost">
          <Link href={cancelHref}>Cancel</Link>
        </Button>
      </FormActions>
    </form>
  );
}
