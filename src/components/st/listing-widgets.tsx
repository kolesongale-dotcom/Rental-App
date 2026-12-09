"use client";

import { useState, useTransition } from "react";
import { Calculator, Pause, Pencil, Plus, Rocket, Trash2, Undo2, Archive } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useSubmit } from "@/components/lt/form";
import { formatISODate } from "@/lib/dates";
import { centsToInput, formatCents } from "@/lib/money";
import { bpsText, FEE_CALC_LABELS, FEE_TYPE_LABELS } from "@/lib/stays/listing";
import type { Quote } from "@/lib/stays/pricing";
import { checkPriceAction, deleteFeeAction, deleteTaxAction, listingStatusAction, saveFeeAction, saveTaxAction } from "@/app/(staff)/st/actions";
import { InputError } from "@/components/shared/input-error";
import { FormDialog } from "./dialogs";
import { CheckRow, DollarInput, NativeSelect, StField, TextInput } from "./form";
import { EmptyRow, Muted, Pill } from "./ui";

// ───────────────────────── Status actions ─────────────────────────

type Op = "publish" | "pause" | "unpublish" | "archive";

export function ListingStatusActions({ id, status, gaps }: { id: string; status: "draft" | "published" | "paused" | "archived"; gaps: string[] }) {
  const [confirm, setConfirm] = useState<Op | null>(null);
  const { submit, pending } = useSubmit(() => setConfirm(null));
  if (status === "archived") return null;
  const copy: Record<Op, { title: string; body: string; label: string; destructive?: boolean }> = {
    publish: {
      title: gaps.length ? "Publish with gaps?" : "Publish this listing?",
      body: gaps.length ? `Still missing: ${gaps.join(", ").toLowerCase()}. Guests will be able to find and book it.` : "Guests will be able to find and book it.",
      label: "Publish",
    },
    pause: { title: "Pause this listing?", body: "Guests can't book it until you publish it again. Existing stays aren't affected.", label: "Pause" },
    unpublish: { title: "Move back to draft?", body: "It's hidden from guests until you publish it.", label: "Move to Draft" },
    archive: { title: "Archive this listing?", body: "It's kept as history and can't be changed or booked. You can then create a new listing for the unit.", label: "Archive", destructive: true },
  };
  const c = confirm ? copy[confirm] : null;
  return (
    <>
      {status !== "published" && (
        <Button size="sm" onClick={() => setConfirm("publish")}>
          <Rocket aria-hidden /> Publish
        </Button>
      )}
      {status === "published" && (
        <Button size="sm" variant="outline" onClick={() => setConfirm("pause")}>
          <Pause aria-hidden /> Pause
        </Button>
      )}
      {status === "paused" && (
        <Button size="sm" variant="ghost" onClick={() => setConfirm("unpublish")}>
          <Undo2 aria-hidden /> Move to Draft
        </Button>
      )}
      {status !== "published" && (
        <Button size="sm" variant="ghost" onClick={() => setConfirm("archive")}>
          <Archive aria-hidden /> Archive
        </Button>
      )}
      {c && confirm && <ConfirmDialog open onOpenChange={(o) => !o && setConfirm(null)} title={c.title} description={c.body} confirmLabel={c.label} destructive={c.destructive} pending={pending} onConfirm={() => submit(() => listingStatusAction(id, confirm))} />}
    </>
  );
}

// ───────────────────────── Fees and taxes ─────────────────────────

export type FeeRow = { id: string; name: string; feeType: keyof typeof FEE_TYPE_LABELS; calc: keyof typeof FEE_CALC_LABELS; amountCents: number; percentBps: number; taxable: boolean; required: boolean; isActive: boolean };
export type TaxRow = { id: string; name: string; jurisdiction: string | null; registrationNo: string | null; rateBps: number; inclusive: boolean; isActive: boolean };

const feeAmount = (f: FeeRow) => (f.calc === "percentage" ? bpsText(f.percentBps) : formatCents(f.amountCents));
const feePer = { fixed: "per stay", per_night: "per night", per_guest: "per guest", percentage: "of nightly total" } as const;

export function ChargesPanel({ listingId, fees, taxes, canManage }: { listingId: string; fees: FeeRow[]; taxes: TaxRow[]; canManage: boolean }) {
  const [fee, setFee] = useState<FeeRow | "new" | null>(null);
  const [tax, setTax] = useState<TaxRow | "new" | null>(null);
  return (
    <div className="divide-y">
      <div>
        <div className="flex items-center justify-between gap-2 px-4 pt-3 pb-1">
          <h3 className="text-xs font-medium text-muted-foreground">Fees</h3>
          {canManage && (
            <Button size="sm" variant="ghost" onClick={() => setFee("new")}>
              <Plus aria-hidden /> Add fee
            </Button>
          )}
        </div>
        {fees.length ? (
          <ul className="divide-y">
            {fees.map((f) => (
              <li key={f.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">
                    {f.name} {!f.isActive && <Pill>Off</Pill>} {!f.required && <Pill>Optional</Pill>}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {FEE_TYPE_LABELS[f.feeType]} · {f.taxable ? "taxable" : "not taxed"}
                  </p>
                </div>
                <span className="shrink-0 text-right tabular-nums">
                  {feeAmount(f)} <Muted className="text-xs">{feePer[f.calc]}</Muted>
                </span>
                {canManage && (
                  <Button size="icon" variant="ghost" className="size-8 max-md:size-11" aria-label={`Edit ${f.name}`} onClick={() => setFee(f)}>
                    <Pencil className="size-4" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyRow>No fees. Add a cleaning fee if you charge one.</EmptyRow>
        )}
      </div>
      <div>
        <div className="flex items-center justify-between gap-2 px-4 pt-3 pb-1">
          <h3 className="text-xs font-medium text-muted-foreground">Taxes</h3>
          {canManage && (
            <Button size="sm" variant="ghost" onClick={() => setTax("new")}>
              <Plus aria-hidden /> Add tax
            </Button>
          )}
        </div>
        {taxes.length ? (
          <ul className="divide-y">
            {taxes.map((t) => (
              <li key={t.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">
                    {t.name} {!t.isActive && <Pill>Off</Pill>}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {[t.jurisdiction, t.registrationNo && `Reg. ${t.registrationNo}`, t.inclusive ? "included in prices" : "added to the total"].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <span className="shrink-0 tabular-nums">{bpsText(t.rateBps)}</span>
                {canManage && (
                  <Button size="icon" variant="ghost" className="size-8 max-md:size-11" aria-label={`Edit ${t.name}`} onClick={() => setTax(t)}>
                    <Pencil className="size-4" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyRow>No taxes. Occupancy tax rules are off until you add them (check your state and town).</EmptyRow>
        )}
      </div>
      {fee && <FeeDialog listingId={listingId} fee={fee === "new" ? null : fee} onClose={() => setFee(null)} />}
      {tax && <TaxDialog listingId={listingId} tax={tax === "new" ? null : tax} onClose={() => setTax(null)} />}
    </div>
  );
}

function RemoveButton({ label, onRemove }: { label: string; onRemove: () => Promise<unknown> }) {
  const [pending, start] = useTransition();
  return (
    <Button type="button" variant="ghost" className="text-destructive" disabled={pending} onClick={() => start(async () => void (await onRemove()))}>
      {pending ? <Spinner /> : <Trash2 aria-hidden />} {label}
    </Button>
  );
}

function FeeDialog({ listingId, fee, onClose }: { listingId: string; fee: FeeRow | null; onClose: () => void }) {
  const [v, setV] = useState({
    name: fee?.name ?? "Cleaning fee",
    feeType: fee?.feeType ?? "cleaning",
    calc: fee?.calc ?? "fixed",
    amount: fee && fee.calc !== "percentage" ? centsToInput(fee.amountCents) : "",
    percent: fee && fee.calc === "percentage" ? String(fee.percentBps / 100) : "",
    taxable: fee?.taxable ?? true,
    required: fee?.required ?? true,
    isActive: fee?.isActive ?? true,
  });
  const { submit, pending, errors } = useSubmit(onClose);
  const remove = useSubmit(onClose);
  return (
    <FormDialog
      open
      onClose={onClose}
      title={fee ? "Edit fee" : "Add fee"}
      description="Added to every stay's total. Pet fees apply only when guests bring pets."
      submitLabel={fee ? "Save Fee" : "Add Fee"}
      pending={pending}
      formError={errors.form}
      onSubmit={() => submit(() => saveFeeAction(listingId, fee?.id ?? null, v))}
      extra={fee && <RemoveButton label="Remove" onRemove={async () => remove.submit(() => deleteFeeAction(listingId, fee.id))} />}
    >
      <StField id="name" label="Name" error={errors.name}>
        <TextInput id="name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} invalid={!!errors.name} />
      </StField>
      <div className="grid gap-4 sm:grid-cols-2">
        <StField id="feeType" label="Type" error={errors.feeType}>
          <NativeSelect id="feeType" value={v.feeType} onChange={(e) => setV({ ...v, feeType: e.target.value as FeeRow["feeType"] })}>
            {Object.entries(FEE_TYPE_LABELS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </NativeSelect>
        </StField>
        <StField id="calc" label="Charged" error={errors.calc}>
          <NativeSelect id="calc" value={v.calc} onChange={(e) => setV({ ...v, calc: e.target.value as FeeRow["calc"] })}>
            {Object.entries(FEE_CALC_LABELS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </NativeSelect>
        </StField>
      </div>
      {v.calc === "percentage" ? (
        <StField id="percent" label="Percent" error={errors.percent} hint="Of the nightly total, after any stay discount.">
          <TextInput id="percent" inputMode="decimal" value={v.percent} onChange={(e) => setV({ ...v, percent: e.target.value })} invalid={!!errors.percent} />
        </StField>
      ) : (
        <StField id="amount" label="Amount" error={errors.amount}>
          <DollarInput id="amount" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} suffix={feePer[v.calc]} invalid={!!errors.amount} />
        </StField>
      )}
      <div className="grid gap-1">
        <CheckRow id="taxable" label="Taxable" hint="Occupancy taxes apply to this fee." checked={v.taxable} onChange={(taxable) => setV({ ...v, taxable })} />
        <CheckRow id="required" label="Charged on every stay" hint="Untick for an optional extra (not offered to guests yet)." checked={v.required} onChange={(required) => setV({ ...v, required })} />
        <CheckRow id="isActive" label="On" checked={v.isActive} onChange={(isActive) => setV({ ...v, isActive })} />
      </div>
    </FormDialog>
  );
}

function TaxDialog({ listingId, tax, onClose }: { listingId: string; tax: TaxRow | null; onClose: () => void }) {
  const [v, setV] = useState({
    name: tax?.name ?? "",
    jurisdiction: tax?.jurisdiction ?? "",
    registrationNo: tax?.registrationNo ?? "",
    rate: tax ? String(tax.rateBps / 100) : "",
    inclusive: tax?.inclusive ?? false,
    isActive: tax?.isActive ?? true,
  });
  const { submit, pending, errors } = useSubmit(onClose);
  const remove = useSubmit(onClose);
  return (
    <FormDialog
      open
      onClose={onClose}
      title={tax ? "Edit tax" : "Add tax"}
      description="Applied to the nightly total and taxable fees. Check the rate with your state and town."
      submitLabel={tax ? "Save Tax" : "Add Tax"}
      pending={pending}
      formError={errors.form}
      onSubmit={() => submit(() => saveTaxAction(listingId, tax?.id ?? null, v))}
      extra={tax && <RemoveButton label="Remove" onRemove={async () => remove.submit(() => deleteTaxAction(listingId, tax.id))} />}
    >
      <StField id="name" label="Name" error={errors.name}>
        <TextInput id="name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="e.g. NJ occupancy tax" invalid={!!errors.name} />
      </StField>
      <div className="grid gap-4 sm:grid-cols-2">
        <StField id="rate" label="Rate (%)" error={errors.rate}>
          <TextInput id="rate" inputMode="decimal" value={v.rate} onChange={(e) => setV({ ...v, rate: e.target.value })} invalid={!!errors.rate} />
        </StField>
        <StField id="jurisdiction" label="State or town" optional error={errors.jurisdiction}>
          <TextInput id="jurisdiction" value={v.jurisdiction} onChange={(e) => setV({ ...v, jurisdiction: e.target.value })} />
        </StField>
      </div>
      <StField id="registrationNo" label="Registration number" optional error={errors.registrationNo}>
        <TextInput id="registrationNo" value={v.registrationNo} onChange={(e) => setV({ ...v, registrationNo: e.target.value })} />
      </StField>
      <div className="grid gap-1">
        <CheckRow id="inclusive" label="Already included in prices" hint="Shown to guests as included, not added on top." checked={v.inclusive} onChange={(inclusive) => setV({ ...v, inclusive })} />
        <CheckRow id="isActive" label="On" checked={v.isActive} onChange={(isActive) => setV({ ...v, isActive })} />
      </div>
    </FormDialog>
  );
}

// ───────────────────────── Price check ─────────────────────────

export function PriceCheck({ listingId, defaultIn, defaultOut }: { listingId: string; defaultIn: string; defaultOut: string }) {
  const [v, setV] = useState({ checkIn: defaultIn, checkOut: defaultOut, guests: "2", pets: "0" });
  const [quote, setQuote] = useState<Quote | null>(null);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const run = () =>
    start(async () => {
      const r = await checkPriceAction(listingId, v);
      if (r.ok && r.quote) {
        setQuote(r.quote);
        setError(undefined);
      } else {
        setQuote(null);
        setError(r.errors?.form ?? Object.values(r.errors ?? {})[0] ?? r.message);
      }
    });
  return (
    <div className="space-y-4 p-4">
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
        className="grid grid-cols-2 gap-3"
      >
        <StField id="pc-in" label="Check-in">
          <TextInput id="pc-in" type="date" value={v.checkIn} onChange={(e) => setV({ ...v, checkIn: e.target.value })} />
        </StField>
        <StField id="pc-out" label="Check-out">
          <TextInput id="pc-out" type="date" value={v.checkOut} onChange={(e) => setV({ ...v, checkOut: e.target.value })} />
        </StField>
        <StField id="pc-guests" label="Guests">
          <TextInput id="pc-guests" type="number" min={1} inputMode="numeric" value={v.guests} onChange={(e) => setV({ ...v, guests: e.target.value })} />
        </StField>
        <StField id="pc-pets" label="Pets">
          <TextInput id="pc-pets" type="number" min={0} inputMode="numeric" value={v.pets} onChange={(e) => setV({ ...v, pets: e.target.value })} />
        </StField>
        <div className="col-span-2">
          <Button type="submit" size="sm" variant="outline" disabled={pending}>
            {pending ? <Spinner /> : <Calculator aria-hidden />} Check Price
          </Button>
        </div>
      </form>
      <InputError message={error} />
      {quote?.priceToConfirm && <p className="text-sm text-amber-700 dark:text-amber-400">Some of these nights have no price. Guests can still ask for them; they see “Price to be confirmed”.</p>}
      {quote?.approx && <p className="text-xs text-muted-foreground">Part of a set price range is used, so the nights are pro-rated. Guests see “approx.”</p>}
      {quote && !quote.priceToConfirm && (
        <div aria-live="polite" className="rounded-lg border text-sm">
          <dl className="divide-y">
            <Line label={`${quote.nightCount} night${quote.nightCount === 1 ? "" : "s"}`} cents={quote.lodgingCents + (quote.discount?.cents ?? 0)} hint={`${formatISODate(quote.checkIn)} – ${formatISODate(quote.checkOut)}`} />
            {quote.discount && <Line label={quote.discount.name} cents={-quote.discount.cents} hint={bpsText(quote.discount.bps)} />}
            {quote.fees.map((f) => (
              <Line key={f.name} label={f.name} cents={f.cents} />
            ))}
            {quote.taxes.map((t) => (
              <Line key={t.name} label={t.name} cents={t.cents} hint={bpsText(t.rateBps)} />
            ))}
            <Line label="Total" cents={quote.totalCents} strong />
            {quote.includedTaxes.map((t) => (
              <Line key={t.name} label={`Includes ${t.name}`} cents={t.cents} />
            ))}
            {quote.depositCents > 0 && <Line label="Security deposit (refundable, not in total)" cents={quote.depositCents} />}
          </dl>
          {new Set(quote.nights.map((n) => n.source)).size > 1 && (
            <p className="border-t px-3 py-2 text-xs text-muted-foreground">
              Nightly: {quote.nights.map((n) => `${formatISODate(n.date).slice(0, 5)} ${formatCents(n.listCents)}`).join(" · ")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function Line({ label, cents, hint, strong }: { label: string; cents: number; hint?: string; strong?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 px-3 py-2 ${strong ? "bg-muted/40 font-semibold" : ""}`}>
      <dt>
        {label}
        {hint && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{hint}</span>}
      </dt>
      <dd className="tabular-nums">{formatCents(cents)}</dd>
    </div>
  );
}
