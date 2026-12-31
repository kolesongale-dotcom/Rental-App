"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Mail, Phone } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { useSubmit } from "@/components/lt/form";
import { addDays, addMonths, formatMonthYear, startOfMonth, type ISODate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { previewStayAction, requestQuoteAction } from "@/app/stay/actions";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const longDate = (d: ISODate) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" });

type Held = { start: ISODate; end: ISODate };
type DayState = "past" | "free" | "booked" | "in" | "out";

/** How a day looks on the calendar: a booking's first day is half "check-in", the day it ends half "check-out". */
function useDayState(held: Held[], today: ISODate) {
  return useMemo(() => {
    const night = (d: ISODate) => held.some((h) => h.start <= d && d < h.end);
    return {
      night,
      state(d: ISODate): DayState {
        if (d < today) return "past";
        const tonight = night(d);
        const lastNight = night(addDays(d, -1));
        if (tonight && lastNight) return "booked";
        if (tonight) return "in";
        if (lastNight) return "out";
        return "free";
      },
    };
  }, [held, today]);
}

function Month({ month, today, held, checkIn, checkOut, onPick }: { month: ISODate; today: ISODate; held: Held[]; checkIn: string; checkOut: string; onPick: (d: ISODate) => void }) {
  const { night, state } = useDayState(held, today);
  const first = new Date(`${month}T12:00:00Z`).getUTCDay();
  const days: (ISODate | null)[] = Array.from({ length: first }, () => null);
  for (let d = month; d.slice(0, 7) === month.slice(0, 7); d = addDays(d, 1)) days.push(d);
  const choosingOut = !!checkIn && !checkOut;
  // Check-out can be any day up to the next booked night (that night's morning is still free).
  const limit = useMemo(() => {
    if (!choosingOut) return null;
    for (let d = checkIn as ISODate, i = 0; i < 800; d = addDays(d, 1), i++) if (night(d)) return d;
    return null;
  }, [choosingOut, checkIn, night]);
  return (
    <div className="grid grid-cols-7 gap-0.5 text-center">
      {WEEKDAYS.map((w) => <div key={w} aria-hidden className="py-1 text-xs font-semibold text-[#333]">{w}</div>)}
      {days.map((d, i) => {
        if (!d) return <div key={`b${i}`} />;
        const s = state(d);
        const disabled = s === "past" || (choosingOut ? d <= checkIn || (limit !== null && d > limit) : night(d));
        const picked = d === checkIn || d === checkOut || (!!checkIn && !!checkOut && d > checkIn && d < checkOut);
        return (
          <button
            key={d}
            type="button"
            disabled={disabled}
            onClick={() => onPick(d)}
            aria-pressed={picked}
            aria-label={`${longDate(d)}, ${s === "past" ? "past" : s === "free" ? "available" : s === "booked" ? "booked" : s === "in" ? "a stay starts" : "a stay ends"}`}
            className={cn("sr-day", `sr-day-${s === "past" ? "past" : s === "free" ? "free" : s === "booked" ? "booked" : s}`, picked && "sr-day-picked", disabled ? "cursor-default" : "cursor-pointer hover:brightness-110")}
          >
            {Number(d.slice(8))}
          </button>
        );
      })}
    </div>
  );
}

function Legend() {
  const item = (label: string, cls: string) => (
    <div className="flex flex-col items-center gap-1 text-[0.7rem] font-semibold">
      {label}
      <span className={cn("block size-6 border border-[#999]", cls)} aria-hidden />
    </div>
  );
  return (
    <div className="mt-2 grid grid-cols-4 gap-1" aria-label="Calendar key">
      {item("Available:", "sr-day-free")}
      {item("Booked:", "sr-day-booked")}
      {item("CheckIn:", "sr-day-in")}
      {item("CheckOut:", "sr-day-out")}
    </div>
  );
}

const select = "h-9 rounded border border-[var(--stay-line-strong)] bg-white px-2 text-sm";

type Preview = { ok: true; totalCents: number; approx: boolean; toConfirm: boolean; nights: number } | { ok: false; message: string } | null;

/** The sticky "Contact & Prices" box on a unit's page (D-085, Shore Rentals layout). */
export function ContactPrices({
  slug,
  today,
  held,
  sleeps,
  petsAllowed,
  changeover,
  contact,
  initial,
}: {
  slug: string;
  today: ISODate;
  held: Held[];
  sleeps: number;
  petsAllowed: boolean;
  changeover: string | null;
  contact: { name: string | null; email: string | null; phone: string | null };
  initial: { checkIn: string; checkOut: string };
}) {
  const router = useRouter();
  const [checkIn, setCheckIn] = useState(initial.checkIn);
  const [checkOut, setCheckOut] = useState(initial.checkOut);
  const [adults, setAdults] = useState(Math.min(2, sleeps));
  const [children, setChildren] = useState(0);
  const [pets, setPets] = useState(0);
  const [offset, setOffset] = useState(() => {
    if (!initial.checkIn) return 0;
    const [a, b] = [startOfMonth(today), startOfMonth(initial.checkIn as ISODate)];
    return Math.max(0, (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7)));
  });
  const [expanded, setExpanded] = useState(false);
  const [preview, setPreview] = useState<Preview>(null);
  const [checking, startCheck] = useTransition();
  const { submit, pending, errors } = useSubmit((r) => router.push(`/stay/checkout/${r.values?.token}`), { quiet: true });

  const ready = !!checkIn && !!checkOut && checkOut > checkIn;
  useEffect(() => {
    if (!ready) return;
    let stale = false;
    startCheck(async () => {
      const r = await previewStayAction(slug, { checkIn, checkOut, adults, children, pets });
      if (stale) return;
      const v = r.values ?? {};
      setPreview(r.ok ? { ok: true, totalCents: Number(v.totalCents), approx: v.approx === "true", toConfirm: v.toConfirm === "true", nights: Number(v.nights) } : { ok: false, message: r.errors?.form ?? Object.values(r.errors ?? {})[0] ?? r.message ?? "Those dates can't be booked." });
    });
    return () => {
      stale = true;
    };
  }, [ready, slug, checkIn, checkOut, adults, children, pets]);

  const pick = (d: ISODate) => {
    setPreview(null);
    if (!checkIn || checkOut || d <= checkIn) {
      setCheckIn(d);
      setCheckOut("");
    } else setCheckOut(d);
  };
  const base = startOfMonth(today);
  const months = expanded ? [0, 1, 2] : [0];
  const err = errors.form ?? errors.checkIn ?? errors.checkOut ?? errors.adults ?? errors.children ?? errors.pets;
  const shown = ready ? preview : null;

  return (
    <section aria-labelledby="contact-prices">
      <h2 id="contact-prices" className="stay-display mb-3 text-center text-[1.35rem]">Contact &amp; Prices</h2>
      <form
        noValidate
        className="stay-card p-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit(() => requestQuoteAction(slug, { checkIn, checkOut, adults, children, pets }));
        }}
      >
        <fieldset>
          <legend className="mb-1 w-full text-center text-sm font-bold">Check In - Check Out</legend>
          <div className="grid grid-cols-2 gap-1.5">
            <label className="grid text-xs text-[var(--stay-muted)]">
              Check in
              <input type="date" min={today} value={checkIn} onChange={(e) => { setPreview(null); setCheckIn(e.target.value); if (checkOut && e.target.value >= checkOut) setCheckOut(""); }} className="h-9 w-full min-w-0 rounded border border-[var(--stay-line-strong)] px-1 text-[13px] text-[var(--stay-ink)]" />
            </label>
            <label className="grid text-xs text-[var(--stay-muted)]">
              Check out
              <input type="date" min={checkIn ? addDays(checkIn as ISODate, 1) : today} value={checkOut} onChange={(e) => { setPreview(null); setCheckOut(e.target.value); }} className="h-9 w-full min-w-0 rounded border border-[var(--stay-line-strong)] px-1 text-[13px] text-[var(--stay-ink)]" />
            </label>
          </div>
        </fieldset>

        <p className="mt-2 text-center">
          <button type="button" className="sr-link text-sm" onClick={() => setExpanded((x) => !x)} aria-expanded={expanded}>{expanded ? "Smaller Calendar" : "Expand Calendar"}</button>
        </p>

        <div className="sr-cal mx-auto mt-1 max-w-[17rem]">
          <div className="mb-1 flex items-center justify-between rounded bg-[#f6f5f1] px-1 py-1">
            <button type="button" onClick={() => setOffset((o) => Math.max(0, o - 1))} disabled={offset === 0} aria-label="Previous month" className="flex size-7 items-center justify-center rounded-full text-[#b0412e] disabled:opacity-30"><ChevronLeft className="size-4" aria-hidden /></button>
            <p className="font-serif text-[0.95rem] font-semibold text-[#333]" aria-live="polite">{formatMonthYear(addMonths(base, offset))}{expanded ? ` – ${formatMonthYear(addMonths(base, offset + 2))}` : ""}</p>
            <button type="button" onClick={() => setOffset((o) => Math.min(23, o + 1))} disabled={offset >= 23} aria-label="Next month" className="flex size-7 items-center justify-center rounded-full text-[#b0412e] disabled:opacity-30"><ChevronRight className="size-4" aria-hidden /></button>
          </div>
          <div className="space-y-3">
            {months.map((m) => (
              <div key={m}>
                {expanded && <p className="mb-0.5 text-center text-xs font-semibold text-[#333]">{formatMonthYear(addMonths(base, offset + m))}</p>}
                <Month month={addMonths(base, offset + m)} today={today} held={held} checkIn={checkIn} checkOut={checkOut} onPick={pick} />
              </div>
            ))}
          </div>
        </div>
        <Legend />
        {changeover && <p className="mt-2 text-center text-xs text-[var(--stay-muted)]">Stays run {changeover}.</p>}

        <div className="mt-3 grid grid-cols-3 gap-1.5 text-xs text-[var(--stay-muted)]">
          <label className="grid">Adults<select className={select} value={adults} onChange={(e) => setAdults(Number(e.target.value))}>{Array.from({ length: Math.max(1, sleeps) }, (_, n) => <option key={n} value={n + 1}>{n + 1}</option>)}</select></label>
          <label className="grid">Children<select className={select} value={children} onChange={(e) => setChildren(Number(e.target.value))}>{Array.from({ length: Math.max(1, sleeps) }, (_, n) => <option key={n} value={n}>{n}</option>)}</select></label>
          <label className="grid">Pets{petsAllowed ? <select className={select} value={pets} onChange={(e) => setPets(Number(e.target.value))}>{[0, 1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}</select> : <span className="flex h-9 items-center text-sm text-[var(--stay-ink)]">Not allowed</span>}</label>
        </div>

        <div className="mt-3 min-h-14 text-center" aria-live="polite">
          {!ready ? (
            <p className="text-sm text-[var(--stay-muted)]">{checkIn ? "Now pick your check-out day." : "Pick your check-in day on the calendar."}</p>
          ) : checking || !shown ? (
            <p className="text-sm text-[var(--stay-muted)]"><Spinner /> Checking…</p>
          ) : shown.ok ? (
            <>
              <p className="font-bold text-[var(--sr-ok-text)]">Dates Available</p>
              <p className="mt-1 text-xl">{shown.toConfirm ? <span className="text-base">Price to be confirmed</span> : <>{formatCents(shown.totalCents)} <span className="text-xs">approx.</span></>}</p>
              <p className="text-xs text-[var(--stay-muted)]">{shown.nights} night{shown.nights === 1 ? "" : "s"}{shown.toConfirm ? "" : ", fees and taxes included"}</p>
            </>
          ) : (
            <p className="font-semibold text-[var(--stay-danger)]">{shown.message}</p>
          )}
        </div>

        {err && <p role="alert" className="mt-2 rounded bg-[var(--stay-danger-soft)] px-3 py-2 text-sm text-[var(--stay-danger)]">{err}</p>}
        <button type="submit" className="stay-button mt-3 w-full" disabled={pending || !ready || (shown !== null && !shown.ok)}>
          {pending && <Spinner />} Request dates
        </button>
        <p className="mt-1 text-center text-xs text-[var(--stay-muted)]">No payment now. We&apos;ll reply within 72 hours.</p>

        {(contact.name || contact.phone || contact.email) && (
          <div className="mt-4 border-t border-[var(--stay-line-strong)] pt-3 text-center text-sm">
            {(contact.name || contact.phone) && (
              <p>
                {contact.name}
                {contact.name && contact.phone ? " " : ""}
                {contact.phone && <a className="sr-link inline-flex items-center gap-1" href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`}><Phone className="size-3.5" aria-hidden />{contact.phone}</a>}
              </p>
            )}
            {contact.email && <p className="mt-2"><a className="sr-link inline-flex items-center gap-1.5 text-lg" href={`mailto:${contact.email}`}><Mail className="size-4" aria-hidden />Contact Owner</a></p>}
          </div>
        )}
        <p className="mt-2 text-center text-sm"><Link className="sr-link tap" href="/stay#units">View All Rentals</Link></p>
      </form>
    </section>
  );
}
