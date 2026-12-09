"use client";

import { useMemo, useState } from "react";
import { CalendarRange, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useSubmit } from "@/components/lt/form";
import { formatISODate } from "@/lib/dates";
import { centsToInput, formatCents } from "@/lib/money";
import { WEEKDAYS } from "@/lib/stays/range-pricing";
import { deletePriceRangesAction, fillPriceRangesAction, savePriceRangeAction, savePriceSettingsAction } from "@/app/(staff)/st/actions";
import { FormDialog } from "./dialogs";
import { CheckRow, DollarInput, FormActions, NativeSelect, StField, TextInput } from "./form";
import { Callout, Muted, Pill, Section } from "./ui";
import { cn } from "@/lib/utils";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "MM-DD" picked as a month and a day. */
function MonthDay({ id, value, onChange, invalid }: { id: string; value: string; onChange: (v: string) => void; invalid?: boolean }) {
  const [m, d] = value ? value.split("-") : ["", ""];
  const set = (mm: string, dd: string) => onChange(mm && dd ? `${mm}-${dd}` : mm ? `${mm}-01` : "");
  return (
    <div className="flex gap-2">
      <NativeSelect id={id} aria-label="Month" value={m} onChange={(e) => set(e.target.value, d || "01")} invalid={invalid}>
        <option value="">—</option>
        {MONTHS.map((name, i) => (
          <option key={name} value={String(i + 1).padStart(2, "0")}>
            {name}
          </option>
        ))}
      </NativeSelect>
      <NativeSelect aria-label="Day" value={d} onChange={(e) => set(m, e.target.value)} disabled={!m} invalid={invalid}>
        {Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, "0")).map((x) => (
          <option key={x} value={x}>
            {Number(x)}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}

function DaySelect({ id, value, onChange, invalid }: { id: string; value: string; onChange: (v: string) => void; invalid?: boolean }) {
  return (
    <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value)} invalid={invalid}>
      <option value="">Pick a day</option>
      {WEEKDAYS.map((w, i) => (
        <option key={w} value={i}>
          {w}
        </option>
      ))}
    </NativeSelect>
  );
}

export type PriceSettings = { nightly: string; monthly: string; changeoverOn: boolean; checkInWeekday: string; checkOutWeekday: string; changeoverFrom: string; changeoverTo: string };

/** Nightly and monthly fallbacks and the changeover rule. */
export function PriceSettingsForm({ unitId, initial, canManage }: { unitId: string; initial: PriceSettings; canManage: boolean }) {
  const [v, setV] = useState(initial);
  const { submit, pending, errors } = useSubmit();
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit(() =>
          savePriceSettingsAction(unitId, {
            ...v,
            checkInWeekday: v.checkInWeekday === "" ? null : v.checkInWeekday,
            checkOutWeekday: v.checkOutWeekday === "" ? null : v.checkOutWeekday,
            changeoverFrom: v.changeoverFrom || null,
            changeoverTo: v.changeoverTo || null,
          }),
        );
      }}
    >
      <fieldset disabled={!canManage} className="space-y-6">
        <Section title="Stays run" icon={CalendarRange} description="Turn this on to only take requests for stays that start and end on set days, e.g. Saturday to Saturday in summer.">
          <div className="space-y-4">
            <CheckRow id="changeoverOn" label="Fixed check-in and check-out days" checked={v.changeoverOn} onChange={(c) => setV({ ...v, changeoverOn: c })} />
            {v.changeoverOn && (
              <div className="grid gap-4 sm:grid-cols-2">
                <StField id="checkInWeekday" label="Check-in day" error={errors.checkInWeekday}>
                  <DaySelect id="checkInWeekday" value={v.checkInWeekday} onChange={(x) => setV({ ...v, checkInWeekday: x })} invalid={!!errors.checkInWeekday} />
                </StField>
                <StField id="checkOutWeekday" label="Check-out day" error={errors.checkOutWeekday}>
                  <DaySelect id="checkOutWeekday" value={v.checkOutWeekday} onChange={(x) => setV({ ...v, checkOutWeekday: x })} invalid={!!errors.checkOutWeekday} />
                </StField>
                <StField id="changeoverFrom" label="From" optional error={errors.changeoverFrom} hint="Blank for all year.">
                  <MonthDay id="changeoverFrom" value={v.changeoverFrom} onChange={(x) => setV({ ...v, changeoverFrom: x })} invalid={!!errors.changeoverFrom} />
                </StField>
                <StField id="changeoverTo" label="Until" optional error={errors.changeoverTo}>
                  <MonthDay id="changeoverTo" value={v.changeoverTo} onChange={(x) => setV({ ...v, changeoverTo: x })} invalid={!!errors.changeoverTo} />
                </StField>
              </div>
            )}
          </div>
        </Section>
        <Section title="Dates without a set price" description="Optional. Used for any night not covered by a set price below. Leave both blank and those dates show “Price to be confirmed”.">
          <div className="grid gap-4 sm:grid-cols-2">
            <StField id="nightly" label="Per night" optional error={errors.nightly}>
              <DollarInput id="nightly" value={v.nightly} onChange={(e) => setV({ ...v, nightly: e.target.value })} suffix="per night" invalid={!!errors.nightly} />
            </StField>
            <StField id="monthly" label="Per month" optional error={errors.monthly} hint="For stays of 4 weeks or more.">
              <DollarInput id="monthly" value={v.monthly} onChange={(e) => setV({ ...v, monthly: e.target.value })} suffix="per month" invalid={!!errors.monthly} />
            </StField>
          </div>
        </Section>
      </fieldset>
      {canManage && (
        <FormActions className="mt-4">
          <Button type="submit" disabled={pending}>
            {pending && <Spinner />}
            Save
          </Button>
        </FormActions>
      )}
    </form>
  );
}

export type RangeRow = { id: string; startDate: string; endDate: string; nights: number; totalCents: number; booked: string | null; past: boolean };

/** The list of set prices, with add, edit, remove and "Fill weeks". */
export function PriceRanges({ unitId, ranges, canManage, defaultDays }: { unitId: string; ranges: RangeRow[]; canManage: boolean; defaultDays: { inDay: string; outDay: string } }) {
  const [edit, setEdit] = useState<RangeRow | "new" | null>(null);
  const [fill, setFill] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const [showPast, setShowPast] = useState(false);
  const { submit, pending } = useSubmit(() => setPicked(new Set()));
  const shown = ranges.filter((r) => showPast || !r.past);
  const pastCount = ranges.length - ranges.filter((r) => !r.past).length;
  const toggle = (id: string) => setPicked((p) => (p.has(id) ? new Set([...p].filter((x) => x !== id)) : new Set([...p, id])));
  return (
    <Section
      title="Set prices"
      count={ranges.filter((r) => !r.past).length}
      description="A price for a whole stay: check-in to check-out. Guests see these dates and prices in the availability list."
      action={
        canManage && (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setFill(true)}>
              <CalendarRange aria-hidden /> Fill weeks
            </Button>
            <Button size="sm" onClick={() => setEdit("new")}>
              <Plus aria-hidden /> Add price
            </Button>
          </div>
        )
      }
      flush
    >
      {shown.length === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-muted-foreground">No set prices yet. Use Fill weeks to add a season of weeks at once.</p>
      ) : (
        <ul className="divide-y">
          {shown.map((r) => (
            <li key={r.id} className={cn("flex items-center gap-3 px-4 py-2.5 text-sm", r.past && "text-muted-foreground")}>
              {canManage && <input type="checkbox" aria-label={`Select ${formatISODate(r.startDate)} to ${formatISODate(r.endDate)}`} className="size-4 accent-primary" checked={picked.has(r.id)} onChange={() => toggle(r.id)} />}
              <span className="min-w-0 flex-1 tabular-nums">
                {formatISODate(r.startDate)} → {formatISODate(r.endDate)}
                <span className="ml-2 text-xs text-muted-foreground">
                  {WEEKDAYS[new Date(`${r.startDate}T12:00:00Z`).getUTCDay()].slice(0, 3)}–{WEEKDAYS[new Date(`${r.endDate}T12:00:00Z`).getUTCDay()].slice(0, 3)} · {r.nights} night{r.nights === 1 ? "" : "s"}
                </span>
              </span>
              {r.booked && <Pill tone={r.booked === "Reserved" ? "info" : "neutral"}>{r.booked}</Pill>}
              <span className="w-24 text-right font-medium tabular-nums">{formatCents(r.totalCents)}</span>
              {canManage && (
                <Button variant="ghost" size="icon" className="size-8" aria-label={`Edit ${formatISODate(r.startDate)} price`} onClick={() => setEdit(r)}>
                  <Pencil aria-hidden />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5">
        {pastCount > 0 ? (
          <Button variant="ghost" size="sm" onClick={() => setShowPast((x) => !x)}>
            {showPast ? "Hide past prices" : `Show ${pastCount} past`}
          </Button>
        ) : (
          <span />
        )}
        {canManage && picked.size > 0 && (
          <Button variant="outline" size="sm" onClick={() => setConfirm(true)} disabled={pending}>
            <Trash2 aria-hidden /> Remove {picked.size} selected
          </Button>
        )}
      </div>
      {edit && <RangeDialog unitId={unitId} row={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
      {fill && <FillDialog unitId={unitId} defaultDays={defaultDays} onClose={() => setFill(false)} />}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Remove ${picked.size} ${picked.size === 1 ? "price" : "prices"}?`}
        description="Those dates go back to the nightly price, or “Price to be confirmed”. Stays already requested keep their price."
        confirmLabel="Remove"
        destructive
        pending={pending}
        onConfirm={() => {
          setConfirm(false);
          submit(() => deletePriceRangesAction(unitId, [...picked]));
        }}
      />
    </Section>
  );
}

function RangeDialog({ unitId, row, onClose }: { unitId: string; row: RangeRow | null; onClose: () => void }) {
  const [v, setV] = useState({ checkIn: row?.startDate ?? "", checkOut: row?.endDate ?? "", total: row ? centsToInput(row.totalCents) : "" });
  const [remove, setRemove] = useState(false);
  const { submit, pending, errors } = useSubmit(onClose, { quiet: false });
  return (
    <FormDialog
      open
      onClose={onClose}
      title={row ? "Change price" : "Add a price"}
      description="The price for the whole stay, from check-in to check-out."
      submitLabel={row ? "Save Price" : "Add Price"}
      pending={pending}
      formError={errors.form}
      onSubmit={() => submit(() => savePriceRangeAction(unitId, row?.id ?? null, v))}
      extra={
        row && (
          <Button type="button" variant="ghost" className="text-destructive" disabled={pending} onClick={() => (remove ? submit(() => deletePriceRangesAction(unitId, [row.id])) : setRemove(true))}>
            {remove ? "Click again to remove" : "Remove"}
          </Button>
        )
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <StField id="checkIn" label="Check-in" error={errors.checkIn}>
          <TextInput id="checkIn" type="date" value={v.checkIn} onChange={(e) => setV({ ...v, checkIn: e.target.value })} invalid={!!errors.checkIn} />
        </StField>
        <StField id="checkOut" label="Check-out" error={errors.checkOut}>
          <TextInput id="checkOut" type="date" value={v.checkOut} onChange={(e) => setV({ ...v, checkOut: e.target.value })} invalid={!!errors.checkOut} />
        </StField>
        <StField id="total" label="Price for the stay" error={errors.total} className="sm:col-span-2">
          <DollarInput id="total" value={v.total} onChange={(e) => setV({ ...v, total: e.target.value })} invalid={!!errors.total} />
        </StField>
      </div>
    </FormDialog>
  );
}

function FillDialog({ unitId, defaultDays, onClose }: { unitId: string; defaultDays: { inDay: string; outDay: string }; onClose: () => void }) {
  const [v, setV] = useState({ from: "", until: "", checkInWeekday: defaultDays.inDay || "6", checkOutWeekday: defaultDays.outDay || "6", total: "", replace: false });
  const { submit, pending, errors } = useSubmit(onClose);
  const count = useMemo(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.from) || !/^\d{4}-\d{2}-\d{2}$/.test(v.until) || v.until <= v.from) return null;
    const day = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 86_400_000;
    const inD = Number(v.checkInWeekday);
    const len = ((Number(v.checkOutWeekday) - inD + 7) % 7) || 7;
    let d = day(v.from);
    while (new Date(d * 86_400_000).getUTCDay() !== inD) d++;
    let n = 0;
    for (; d + len <= day(v.until) && n < 200; d += 7) n++;
    return n;
  }, [v]);
  return (
    <FormDialog
      open
      onClose={onClose}
      title="Fill weeks"
      description="Adds one price for every stay between two dates, all at the same price. You can change single weeks afterwards."
      submitLabel={count ? `Add ${count} ${count === 1 ? "Price" : "Prices"}` : "Add Prices"}
      pending={pending}
      formError={errors.form}
      onSubmit={() => submit(() => fillPriceRangesAction(unitId, v))}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <StField id="from" label="First check-in on or after" error={errors.from}>
          <TextInput id="from" type="date" value={v.from} onChange={(e) => setV({ ...v, from: e.target.value })} invalid={!!errors.from} />
        </StField>
        <StField id="until" label="Last check-out by" error={errors.until}>
          <TextInput id="until" type="date" value={v.until} onChange={(e) => setV({ ...v, until: e.target.value })} invalid={!!errors.until} />
        </StField>
        <StField id="fillIn" label="Check-in day" error={errors.checkInWeekday}>
          <DaySelect id="fillIn" value={v.checkInWeekday} onChange={(x) => setV({ ...v, checkInWeekday: x })} />
        </StField>
        <StField id="fillOut" label="Check-out day" error={errors.checkOutWeekday}>
          <DaySelect id="fillOut" value={v.checkOutWeekday} onChange={(x) => setV({ ...v, checkOutWeekday: x })} />
        </StField>
        <StField id="fillTotal" label="Price for each stay" error={errors.total} className="sm:col-span-2">
          <DollarInput id="fillTotal" value={v.total} onChange={(e) => setV({ ...v, total: e.target.value })} invalid={!!errors.total} />
        </StField>
        <div className="sm:col-span-2">
          <CheckRow id="replace" label="Replace prices already set in these dates" hint="Off: weeks that already have a price are skipped." checked={v.replace} onChange={(replace) => setV({ ...v, replace })} />
        </div>
      </div>
      {count === 0 && <Callout tone="warning" title="No full stay fits">Pick a later last check-out.</Callout>}
      {count != null && count > 0 && <Muted className="text-xs">{count} {count === 1 ? "stay" : "stays"} will be added.</Muted>}
    </FormDialog>
  );
}
