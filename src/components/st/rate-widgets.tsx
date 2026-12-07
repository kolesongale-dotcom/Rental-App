"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleOff, Pencil, Plus, Power, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useSubmit } from "@/components/lt/form";
import { addDays, formatRange, formatISODate } from "@/lib/dates";
import { centsToInput, formatCents } from "@/lib/money";
import { bpsText, CANCELLATION_TYPE_LABELS } from "@/lib/stays/listing";
import { deleteSeasonAction, ratePlanStatusAction, savePolicyAction, saveRatePlanAction, saveSeasonAction } from "@/app/(staff)/st/actions";
import { FormDialog } from "./dialogs";
import { CheckRow, DollarInput, FormActions, NativeSelect, StField, TextArea, TextInput } from "./form";
import { Callout, EmptyRow, Muted, Pill, Section } from "./ui";

// ───────────────────────── Rate plan form ─────────────────────────

export type PlanFormValues = { listingId: string; name: string; baseNightly: string; minStay: string; maxStay: string; weeklyDiscount: string; monthlyDiscount: string; cancellationPolicyId: string; isDefault: boolean };

export function RatePlanForm({ planId, initial, listings, policies }: { planId: string | null; initial: PlanFormValues; listings: { id: string; label: string }[]; policies: { id: string; name: string }[] }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const set = (k: keyof PlanFormValues) => (e: { target: { value: string } }) => setV((p) => ({ ...p, [k]: e.target.value }));
  const { submit, pending, errors } = useSubmit((r) => router.push(`/st/rates/${r.values?.id ?? planId}`));
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit(() => saveRatePlanAction(planId, v));
      }}
      className="space-y-6"
    >
      {errors.form && <Callout live tone="warning" title="That wasn't saved">{errors.form}</Callout>}
      <Section title="Plan">
        <div className="grid gap-4 sm:grid-cols-6">
          <StField id="listingId" label="Listing" error={errors.listingId} hint={planId ? "A plan stays on its listing." : undefined} className="sm:col-span-6">
            <NativeSelect id="listingId" value={v.listingId} onChange={set("listingId")} disabled={!!planId} invalid={!!errors.listingId}>
              <option value="" disabled>
                Choose a listing
              </option>
              {listings.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </NativeSelect>
          </StField>
          <StField id="name" label="Name" error={errors.name} className="sm:col-span-3">
            <TextInput id="name" value={v.name} onChange={set("name")} placeholder="e.g. Standard" invalid={!!errors.name} />
          </StField>
          <StField id="baseNightly" label="Nightly rate" error={errors.baseNightly} className="sm:col-span-3">
            <DollarInput id="baseNightly" value={v.baseNightly} onChange={set("baseNightly")} suffix="per night" invalid={!!errors.baseNightly} />
          </StField>
          <StField id="minStay" label="Minimum stay" optional error={errors.minStay} hint="Nights. Blank uses the listing's." className="sm:col-span-3">
            <TextInput id="minStay" type="number" min={1} inputMode="numeric" value={v.minStay} onChange={set("minStay")} invalid={!!errors.minStay} />
          </StField>
          <StField id="maxStay" label="Maximum stay" optional error={errors.maxStay} hint="Nights. Blank uses the listing's." className="sm:col-span-3">
            <TextInput id="maxStay" type="number" min={1} inputMode="numeric" value={v.maxStay} onChange={set("maxStay")} invalid={!!errors.maxStay} />
          </StField>
          <StField id="weeklyDiscount" label="Weekly discount (%)" optional error={errors.weeklyDiscount} hint="Stays of 7 nights or more." className="sm:col-span-3">
            <TextInput id="weeklyDiscount" inputMode="decimal" value={v.weeklyDiscount} onChange={set("weeklyDiscount")} invalid={!!errors.weeklyDiscount} />
          </StField>
          <StField id="monthlyDiscount" label="Monthly discount (%)" optional error={errors.monthlyDiscount} hint="Stays of 28 nights or more (instead of weekly)." className="sm:col-span-3">
            <TextInput id="monthlyDiscount" inputMode="decimal" value={v.monthlyDiscount} onChange={set("monthlyDiscount")} invalid={!!errors.monthlyDiscount} />
          </StField>
          <StField id="cancellationPolicyId" label="Cancellation policy" optional error={errors.cancellationPolicyId} hint="Blank uses the listing's." className="sm:col-span-6">
            <NativeSelect id="cancellationPolicyId" value={v.cancellationPolicyId} onChange={set("cancellationPolicyId")}>
              <option value="">Use the listing&apos;s policy</option>
              {policies.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </NativeSelect>
          </StField>
          <div className="sm:col-span-6">
            <CheckRow id="isDefault" label="Default plan for this listing" hint="The default active plan prices every stay." checked={v.isDefault} onChange={(isDefault) => setV((p) => ({ ...p, isDefault }))} />
          </div>
        </div>
      </Section>
      <FormActions>
        <Button type="submit" disabled={pending}>
          {pending && <Spinner />}
          {planId ? "Save Rate Plan" : "Create Rate Plan"}
        </Button>
        <Button asChild variant="ghost">
          <Link href={planId ? `/st/rates/${planId}` : "/st/rates"}>Cancel</Link>
        </Button>
      </FormActions>
    </form>
  );
}

// ───────────────────────── Plan status ─────────────────────────

export function PlanActions({ id, status, isDefault }: { id: string; status: "active" | "inactive"; isDefault: boolean }) {
  const [confirm, setConfirm] = useState<"activate" | "deactivate" | "make_default" | null>(null);
  const { submit, pending } = useSubmit(() => setConfirm(null));
  const copy = {
    activate: { title: "Turn this plan on?", body: "If it's the default, it prices new stays right away.", label: "Turn On" },
    deactivate: { title: "Turn this plan off?", body: "New stays use another active plan, or the listing's own rate.", label: "Turn Off" },
    make_default: { title: "Make this the default plan?", body: "It prices new stays on this listing from now on.", label: "Make Default" },
  } as const;
  return (
    <>
      {!isDefault && (
        <Button size="sm" variant="outline" onClick={() => setConfirm("make_default")}>
          <Star aria-hidden /> Make Default
        </Button>
      )}
      <Button size="sm" variant="ghost" onClick={() => setConfirm(status === "active" ? "deactivate" : "activate")}>
        {status === "active" ? <CircleOff aria-hidden /> : <Power aria-hidden />} {status === "active" ? "Turn Off" : "Turn On"}
      </Button>
      {confirm && <ConfirmDialog open onOpenChange={(o) => !o && setConfirm(null)} title={copy[confirm].title} description={copy[confirm].body} confirmLabel={copy[confirm].label} pending={pending} onConfirm={() => submit(() => ratePlanStatusAction(id, confirm))} />}
    </>
  );
}

// ───────────────────────── Seasons ─────────────────────────

export type SeasonRow = { id: string; name: string; startDate: string; endDate: string; nightlyCents: number | null; adjustmentBps: number | null; minStay: number | null; priority: number; isActive: boolean; past: boolean };

export function SeasonsPanel({ planId, baseNightlyCents, seasons, canManage, today }: { planId: string; baseNightlyCents: number; seasons: SeasonRow[]; canManage: boolean; today: string }) {
  const [edit, setEdit] = useState<SeasonRow | "new" | null>(null);
  const price = (s: SeasonRow) => (s.nightlyCents != null ? formatCents(s.nightlyCents) : `${s.adjustmentBps! > 0 ? "+" : ""}${bpsText(s.adjustmentBps!)} (${formatCents(baseNightlyCents + Math.round((baseNightlyCents * s.adjustmentBps!) / 10000))})`);
  return (
    <Section
      title="Seasons"
      count={seasons.filter((s) => !s.past).length}
      description="Date windows with their own nightly price. Where windows overlap, the higher priority wins."
      action={
        canManage && (
          <Button size="sm" variant="ghost" onClick={() => setEdit("new")}>
            <Plus aria-hidden /> Add season
          </Button>
        )
      }
      flush
    >
      {seasons.length ? (
        <ul className="divide-y">
          {seasons.map((s) => (
            <li key={s.id} className={`flex items-center gap-3 px-4 py-3 text-sm ${s.past ? "opacity-60" : ""}`}>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {s.name} {!s.isActive && <Pill>Off</Pill>} {s.past && <Pill>Past</Pill>}
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatRange(s.startDate, addDays(s.endDate, -1))} · priority {s.priority}
                  {s.minStay ? ` · ${s.minStay}-night minimum` : ""}
                </p>
              </div>
              <span className="shrink-0 text-right tabular-nums">{price(s)}</span>
              {canManage && (
                <Button size="icon" variant="ghost" className="size-8 max-md:size-11" aria-label={`Edit ${s.name}`} onClick={() => setEdit(s)}>
                  <Pencil className="size-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyRow>No seasons. Every night uses the plan&apos;s nightly rate.</EmptyRow>
      )}
      {edit && <SeasonDialog planId={planId} season={edit === "new" ? null : edit} today={today} onClose={() => setEdit(null)} />}
    </Section>
  );
}

function SeasonDialog({ planId, season, today, onClose }: { planId: string; season: SeasonRow | null; today: string; onClose: () => void }) {
  const [v, setV] = useState({
    name: season?.name ?? "",
    startDate: season?.startDate ?? today,
    lastNight: season ? addDays(season.endDate, -1) : addDays(today, 6),
    kind: season?.adjustmentBps != null ? "adjust" : "price",
    nightly: season?.nightlyCents != null ? centsToInput(season.nightlyCents) : "",
    adjustment: season?.adjustmentBps != null ? String(season.adjustmentBps / 100) : "",
    minStay: season?.minStay ? String(season.minStay) : "",
    priority: String(season?.priority ?? 0),
    isActive: season?.isActive ?? true,
  });
  const { submit, pending, errors } = useSubmit(onClose);
  const remove = useSubmit(onClose);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(v.lastNight);
  return (
    <FormDialog
      open
      onClose={onClose}
      title={season ? "Edit season" : "Add season"}
      description="For example summer weekends, holidays or a slow winter month."
      submitLabel={season ? "Save Season" : "Add Season"}
      pending={pending}
      formError={errors.form}
      onSubmit={() => {
        const { lastNight, ...rest } = v;
        submit(() => saveSeasonAction(planId, season?.id ?? null, { ...rest, endDate: valid ? addDays(lastNight, 1) : "" }));
      }}
      extra={
        season && (
          <Button type="button" variant="ghost" className="text-destructive" disabled={remove.pending} onClick={() => remove.submit(() => deleteSeasonAction(planId, season.id))}>
            {remove.pending && <Spinner />} Remove
          </Button>
        )
      }
    >
      <StField id="name" label="Name" error={errors.name}>
        <TextInput id="name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="e.g. Summer" invalid={!!errors.name} />
      </StField>
      <div className="grid gap-4 sm:grid-cols-2">
        <StField id="startDate" label="First night" error={errors.startDate}>
          <TextInput id="startDate" type="date" value={v.startDate} onChange={(e) => setV({ ...v, startDate: e.target.value })} invalid={!!errors.startDate} />
        </StField>
        <StField id="endDate" label="Last night" error={errors.endDate}>
          <TextInput id="endDate" type="date" value={v.lastNight} onChange={(e) => setV({ ...v, lastNight: e.target.value })} invalid={!!errors.endDate} />
        </StField>
      </div>
      <StField id="kind" label="Price">
        <NativeSelect id="kind" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })}>
          <option value="price">A fixed nightly price</option>
          <option value="adjust">A percentage up or down</option>
        </NativeSelect>
      </StField>
      {v.kind === "price" ? (
        <StField id="nightly" label="Nightly price" error={errors.nightly}>
          <DollarInput id="nightly" value={v.nightly} onChange={(e) => setV({ ...v, nightly: e.target.value })} suffix="per night" invalid={!!errors.nightly} />
        </StField>
      ) : (
        <StField id="adjustment" label="Change (%)" error={errors.adjustment} hint="20 raises the rate by 20%; -15 lowers it by 15%.">
          <TextInput id="adjustment" inputMode="decimal" value={v.adjustment} onChange={(e) => setV({ ...v, adjustment: e.target.value })} invalid={!!errors.adjustment} />
        </StField>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <StField id="minStay" label="Minimum stay" optional error={errors.minStay} hint="Nights, for stays touching this season.">
          <TextInput id="minStay" type="number" min={1} inputMode="numeric" value={v.minStay} onChange={(e) => setV({ ...v, minStay: e.target.value })} invalid={!!errors.minStay} />
        </StField>
        <StField id="priority" label="Priority" error={errors.priority} hint="0 to 100. Higher wins.">
          <TextInput id="priority" type="number" min={0} max={100} inputMode="numeric" value={v.priority} onChange={(e) => setV({ ...v, priority: e.target.value })} invalid={!!errors.priority} />
        </StField>
      </div>
      <CheckRow id="isActive" label="On" checked={v.isActive} onChange={(isActive) => setV({ ...v, isActive })} />
    </FormDialog>
  );
}

// ───────────────────────── Cancellation policies ─────────────────────────

export type PolicyRow = { id: string; name: string; type: keyof typeof CANCELLATION_TYPE_LABELS; summary: string; fullTerms: string | null; freeCancelDays: number; isActive: boolean; uses: number };

export function PoliciesPanel({ policies, canManage }: { policies: PolicyRow[]; canManage: boolean }) {
  const [edit, setEdit] = useState<PolicyRow | "new" | null>(null);
  return (
    <Section
      title="Cancellation policies"
      count={policies.length}
      description="The terms guests agree to. Each listing or rate plan picks one."
      action={
        canManage && (
          <Button size="sm" variant="ghost" onClick={() => setEdit("new")}>
            <Plus aria-hidden /> Add policy
          </Button>
        )
      }
      flush
    >
      {policies.length ? (
        <ul className="divide-y">
          {policies.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {p.name} <Pill>{CANCELLATION_TYPE_LABELS[p.type]}</Pill> {!p.isActive && <Pill>Off</Pill>}
                </p>
                <p className="text-xs text-muted-foreground">{p.summary}</p>
              </div>
              <Muted className="hidden shrink-0 text-xs sm:block">{p.uses ? `In use ${p.uses}×` : "Not used"}</Muted>
              {canManage && (
                <Button size="icon" variant="ghost" className="size-8 max-md:size-11" aria-label={`Edit ${p.name}`} onClick={() => setEdit(p)}>
                  <Pencil className="size-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyRow>No policies yet. Add one so guests know the refund rules.</EmptyRow>
      )}
      {edit && <PolicyDialog policy={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
    </Section>
  );
}

function PolicyDialog({ policy, onClose }: { policy: PolicyRow | null; onClose: () => void }) {
  const [v, setV] = useState({
    name: policy?.name ?? "",
    type: policy?.type ?? "moderate",
    summary: policy?.summary ?? "",
    fullTerms: policy?.fullTerms ?? "",
    freeCancelDays: String(policy?.freeCancelDays ?? 5),
    isActive: policy?.isActive ?? true,
  });
  const { submit, pending, errors } = useSubmit(onClose);
  return (
    <FormDialog
      open
      onClose={onClose}
      title={policy ? "Edit policy" : "Add policy"}
      description="Changes apply to new bookings. Signed agreements keep the terms they were signed with."
      submitLabel={policy ? "Save Policy" : "Add Policy"}
      pending={pending}
      formError={errors.form}
      onSubmit={() => submit(() => savePolicyAction(policy?.id ?? null, v))}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <StField id="name" label="Name" error={errors.name}>
          <TextInput id="name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="e.g. Moderate" invalid={!!errors.name} />
        </StField>
        <StField id="type" label="Kind" error={errors.type}>
          <NativeSelect id="type" value={v.type} onChange={(e) => setV({ ...v, type: e.target.value as PolicyRow["type"] })}>
            {Object.entries(CANCELLATION_TYPE_LABELS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </NativeSelect>
        </StField>
      </div>
      <StField id="freeCancelDays" label="Full refund if cancelled at least" error={errors.freeCancelDays} hint="Days before check-in.">
        <TextInput id="freeCancelDays" type="number" min={0} max={365} inputMode="numeric" value={v.freeCancelDays} onChange={(e) => setV({ ...v, freeCancelDays: e.target.value })} invalid={!!errors.freeCancelDays} />
      </StField>
      <StField id="summary" label="Summary" error={errors.summary} hint="One line guests see before booking.">
        <TextInput id="summary" value={v.summary} onChange={(e) => setV({ ...v, summary: e.target.value })} placeholder="Full refund up to 5 days before check-in." invalid={!!errors.summary} />
      </StField>
      <StField id="fullTerms" label="Full terms" optional error={errors.fullTerms}>
        <TextArea id="fullTerms" rows={4} value={v.fullTerms} onChange={(e) => setV({ ...v, fullTerms: e.target.value })} />
      </StField>
      <CheckRow id="isActive" label="Available to choose" checked={v.isActive} onChange={(isActive) => setV({ ...v, isActive })} />
    </FormDialog>
  );
}

export const seasonDateText = (s: { startDate: string; endDate: string }) => `${formatISODate(s.startDate)} – ${formatISODate(addDays(s.endDate, -1))}`;
