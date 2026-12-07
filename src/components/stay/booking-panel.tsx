"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Minus, Plus } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { useSubmit } from "@/components/lt/form";
import { addDays, addMonths, formatISODate, formatMonthYear, startOfMonth, type ISODate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { requestQuoteAction } from "@/app/stay/actions";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const nightsBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const longDate = (d: ISODate) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" });

function Month({ month, today, taken, checkIn, checkOut, onPick }: { month: ISODate; today: ISODate; taken: Set<string>; checkIn: string; checkOut: string; onPick: (d: ISODate) => void }) {
  const first = new Date(`${month}T12:00:00Z`).getUTCDay();
  const days: (ISODate | null)[] = Array.from({ length: first }, () => null);
  for (let d = month; d.slice(0, 7) === month.slice(0, 7); d = addDays(d, 1)) days.push(d);
  // Picking check-out: allowed up to the first taken night after check-in (that night's morning is free).
  const limit = useMemo(() => {
    if (!checkIn || checkOut) return null;
    for (let d = checkIn as ISODate, i = 0; i < 400; d = addDays(d, 1), i++) if (taken.has(d)) return d;
    return null;
  }, [checkIn, checkOut, taken]);
  return (
    <div>
      <h3 className="mb-2 text-center text-sm font-semibold">{formatMonthYear(month)}</h3>
      <div className="grid grid-cols-7 gap-y-1 text-center text-sm">
        {WEEKDAYS.map((w) => <div key={w} aria-hidden className="pb-1 text-xs text-[var(--stay-muted)]">{w}</div>)}
        {days.map((d, i) => {
          if (!d) return <div key={`b${i}`} />;
          const past = d < today;
          const choosingOut = !!checkIn && !checkOut;
          const disabled = past || (choosingOut ? d <= checkIn || (limit !== null && d > limit) : taken.has(d));
          const inRange = checkIn && checkOut && d > checkIn && d < checkOut;
          const edge = d === checkIn || d === checkOut;
          return (
            <button
              key={d}
              type="button"
              disabled={disabled}
              onClick={() => onPick(d)}
              aria-pressed={edge}
              aria-label={`${longDate(d)}${taken.has(d) ? ", booked" : ""}`}
              className={cn(
                "mx-auto flex size-10 items-center justify-center rounded-full tabular-nums transition-colors",
                edge && "bg-[var(--stay-accent)] font-semibold text-[var(--stay-on-accent)]",
                inRange && "rounded-none bg-[var(--stay-paper-3)]",
                !edge && !disabled && "hover:bg-[var(--stay-paper-2)]",
                disabled && "cursor-not-allowed text-[var(--stay-faint)]",
                taken.has(d) && !edge && "line-through",
              )}
            >
              {Number(d.slice(8))}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Counter({ id, label, hint, value, min, max, onChange }: { id: string; label: string; hint?: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <div>
        <p id={id} className="text-sm font-medium">{label}</p>
        {hint && <p className="text-xs text-[var(--stay-muted)]">{hint}</p>}
      </div>
      <div className="flex items-center gap-3" role="group" aria-labelledby={id}>
        <button type="button" className="flex size-9 items-center justify-center rounded-full border border-[var(--stay-line-strong)] disabled:opacity-40" onClick={() => onChange(value - 1)} disabled={value <= min} aria-label={`Fewer ${label.toLowerCase()}`}><Minus className="size-4" aria-hidden /></button>
        <span className="w-5 text-center tabular-nums" aria-live="polite">{value}</span>
        <button type="button" className="flex size-9 items-center justify-center rounded-full border border-[var(--stay-line-strong)] disabled:opacity-40" onClick={() => onChange(value + 1)} disabled={value >= max} aria-label={`More ${label.toLowerCase()}`}><Plus className="size-4" aria-hidden /></button>
      </div>
    </div>
  );
}

// Adapted from Openfront Rental (MIT): booking panel.
export function BookingPanel({ slug, today, taken: takenList, fromCents, minStay, sleeps, instant }: { slug: string; today: ISODate; taken: string[]; fromCents: number; minStay: number; sleeps: number; instant: boolean }) {
  const router = useRouter();
  const taken = useMemo(() => new Set(takenList), [takenList]);
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [adults, setAdults] = useState(Math.min(2, sleeps));
  const [children, setChildren] = useState(0);
  const [pets, setPets] = useState(0);
  const [offset, setOffset] = useState(0);
  const { submit, pending, errors } = useSubmit((r) => router.push(`/stay/checkout/${r.values?.token}`), { quiet: true });
  const base = startOfMonth(today);
  const pick = (d: ISODate) => {
    if (!checkIn || checkOut || d <= checkIn) {
      setCheckIn(d);
      setCheckOut("");
    } else setCheckOut(d);
  };
  const nights = checkIn && checkOut ? nightsBetween(checkIn, checkOut) : 0;
  const err = errors.form ?? errors.checkIn ?? errors.checkOut ?? errors.adults ?? errors.children ?? errors.pets;
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit(() => requestQuoteAction(slug, { checkIn, checkOut, adults, children, pets }));
      }}
      className="stay-card stay-card-raised p-5"
      aria-label="Book your stay"
    >
      <p>
        <span className="text-2xl font-semibold">{formatCents(fromCents)}</span> <span className="text-[var(--stay-muted)]">/ night</span>
      </p>
      <p className="text-sm text-[var(--stay-muted)]">{minStay > 1 ? `${minStay}-night minimum · ` : ""}{instant ? "Book instantly" : "The host confirms your request"}</p>

      <div className="mt-5">
        <div className="mb-2 flex items-center justify-between">
          <button type="button" className="flex size-9 items-center justify-center rounded-full hover:bg-[var(--stay-paper-2)] disabled:opacity-30" onClick={() => setOffset((o) => o - 1)} disabled={offset === 0} aria-label="Previous month"><ChevronLeft className="size-4" aria-hidden /></button>
          <p className="text-xs text-[var(--stay-muted)]" aria-live="polite">{!checkIn ? "Pick your check-in date" : !checkOut ? "Now pick your check-out date" : `${nights} night${nights === 1 ? "" : "s"}`}</p>
          <button type="button" className="flex size-9 items-center justify-center rounded-full hover:bg-[var(--stay-paper-2)] disabled:opacity-30" onClick={() => setOffset((o) => o + 1)} disabled={offset >= 2} aria-label="Next month"><ChevronRight className="size-4" aria-hidden /></button>
        </div>
        <Month month={addMonths(base, offset)} today={today} taken={taken} checkIn={checkIn} checkOut={checkOut} onPick={pick} />
        <p className="mt-2 text-xs text-[var(--stay-muted)]">Crossed-out dates are booked. Showing the next 3 months; type later dates below.</p>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <label className="grid gap-1 text-sm font-medium" htmlFor="checkIn">
          Check-in
          <input id="checkIn" type="date" min={today} value={checkIn} onChange={(e) => { setCheckIn(e.target.value); if (checkOut && e.target.value >= checkOut) setCheckOut(""); }} aria-invalid={!!errors.checkIn} className="h-11 rounded-xl border border-[var(--stay-line-strong)] px-3 font-normal" />
        </label>
        <label className="grid gap-1 text-sm font-medium" htmlFor="checkOut">
          Check-out
          <input id="checkOut" type="date" min={checkIn ? addDays(checkIn as ISODate, 1) : today} value={checkOut} onChange={(e) => setCheckOut(e.target.value)} aria-invalid={!!errors.checkOut} className="h-11 rounded-xl border border-[var(--stay-line-strong)] px-3 font-normal" />
        </label>
      </div>

      <div className="mt-3 divide-y divide-[var(--stay-line)]">
        <Counter id="adults" label="Adults" value={adults} min={1} max={Math.max(1, sleeps - children)} onChange={setAdults} />
        <Counter id="children" label="Children" hint="Ages 2–12" value={children} min={0} max={Math.max(0, sleeps - adults)} onChange={setChildren} />
        <Counter id="pets" label="Pets" value={pets} min={0} max={10} onChange={setPets} />
      </div>
      <p className="text-xs text-[var(--stay-muted)]">Sleeps up to {sleeps}.</p>

      {err && <p role="alert" className="mt-4 rounded-xl bg-[var(--stay-danger-soft)] px-3 py-2 text-sm text-[var(--stay-danger)]">{err}</p>}

      <button type="submit" className="stay-button stay-button-large mt-5 w-full" disabled={pending || !checkIn || !checkOut}>
        {pending && <Spinner />} {checkIn && checkOut ? "See the full price" : "Pick your dates"}
      </button>
      {checkIn && checkOut && <p className="mt-2 text-center text-xs text-[var(--stay-muted)]">{formatISODate(checkIn as ISODate)} – {formatISODate(checkOut as ISODate)} · You won&apos;t be charged yet</p>}
    </form>
  );
}
