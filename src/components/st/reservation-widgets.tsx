"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Ban, CircleCheck, LogIn, LogOut, Plus, Send, UserX, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useSubmit } from "@/components/lt/form";
import { addDays, formatRange } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS } from "@/lib/payments/allocate";
import { OP_LABELS, type ReservationOp } from "@/lib/stays/reservation";
import type { Quote } from "@/lib/stays/pricing";
import { createReservationAction, keepReservationHoldAction, operatorQuoteAction, recordStayPaymentAction, reservationNotesAction, reservationOpAction, sendHostMessageAction, updateGuestAction, voidStayPaymentAction } from "@/app/(staff)/st/actions";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { FormDialog } from "./dialogs";
import { CheckRow, DollarInput, FormActions, NativeSelect, StField, TextArea, TextInput } from "./form";
import { Callout, Section } from "./ui";
import { PriceLines } from "./price-lines";

// ───────────────────────── New reservation ─────────────────────────

export function NewReservationForm({ listings, today, initialListing }: { listings: { id: string; label: string; status: string; capacity: number }[]; today: string; initialListing: string }) {
  const router = useRouter();
  const [v, setV] = useState({ listingId: initialListing, checkIn: addDays(today, 1), checkOut: addDays(today, 3), adults: "2", children: "0", pets: "0", firstName: "", lastName: "", email: "", phone: "", guestNotes: "", internalNotes: "", sendEmail: true });
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((p) => ({ ...p, [k]: e.target.value }));
  const { submit, pending, errors } = useSubmit((r) => router.push(`/st/reservations/${r.values?.id}`));
  const [price, setPrice] = useState<{ quote?: Quote; free?: boolean; error?: string } | null>(null);
  const [pricing, startPricing] = useTransition();
  const seq = useRef(0);
  const { listingId, checkIn, checkOut, adults, children, pets } = v;
  useEffect(() => {
    if (!listingId || !checkIn || !checkOut) return;
    const n = ++seq.current;
    const t = setTimeout(
      () =>
        startPricing(async () => {
          const r = await operatorQuoteAction({ listingId, checkIn, checkOut, adults, children, pets });
          if (n !== seq.current) return;
          setPrice(r.ok ? { quote: r.quote, free: r.free } : { error: r.errors?.form ?? Object.values(r.errors ?? {})[0] ?? r.message });
        }),
      350,
    );
    return () => clearTimeout(t);
  }, [listingId, checkIn, checkOut, adults, children, pets]);
  const chosen = listings.find((l) => l.id === v.listingId);
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit(() => createReservationAction(v));
      }}
      className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]"
    >
      <div className="min-w-0 space-y-6">
        {errors.form && <Callout live tone="warning" title="That wasn't booked">{errors.form}</Callout>}
        <Section title="Stay">
          <div className="grid gap-4 sm:grid-cols-6">
            <StField id="listingId" label="Listing" error={errors.listingId} hint={chosen && chosen.status !== "published" ? "Not live on your site, but you can still book it." : undefined} className="sm:col-span-6">
              <NativeSelect id="listingId" value={v.listingId} onChange={set("listingId")} invalid={!!errors.listingId}>
                <option value="" disabled>Choose a listing</option>
                {listings.map((l) => (
                  <option key={l.id} value={l.id}>{l.label}{l.status !== "published" ? ` (${l.status})` : ""}</option>
                ))}
              </NativeSelect>
            </StField>
            <StField id="checkIn" label="Check-in" error={errors.checkIn} className="sm:col-span-3">
              <TextInput id="checkIn" type="date" min={today} value={v.checkIn} onChange={(e) => setV((p) => ({ ...p, checkIn: e.target.value, checkOut: e.target.value >= p.checkOut ? addDays(e.target.value, 1) : p.checkOut }))} invalid={!!errors.checkIn} />
            </StField>
            <StField id="checkOut" label="Check-out" error={errors.checkOut} className="sm:col-span-3">
              <TextInput id="checkOut" type="date" min={v.checkIn} value={v.checkOut} onChange={set("checkOut")} invalid={!!errors.checkOut} />
            </StField>
            <StField id="adults" label="Adults" error={errors.adults} className="sm:col-span-2">
              <TextInput id="adults" type="number" min={1} inputMode="numeric" value={v.adults} onChange={set("adults")} invalid={!!errors.adults} />
            </StField>
            <StField id="children" label="Children" error={errors.children} className="sm:col-span-2">
              <TextInput id="children" type="number" min={0} inputMode="numeric" value={v.children} onChange={set("children")} />
            </StField>
            <StField id="pets" label="Pets" error={errors.pets} className="sm:col-span-2">
              <TextInput id="pets" type="number" min={0} inputMode="numeric" value={v.pets} onChange={set("pets")} />
            </StField>
          </div>
        </Section>
        <Section title="Guest" description="Matched by email: a returning guest keeps one profile.">
          <div className="grid gap-4 sm:grid-cols-2">
            <StField id="firstName" label="First name" error={errors.firstName}>
              <TextInput id="firstName" autoComplete="off" value={v.firstName} onChange={set("firstName")} invalid={!!errors.firstName} />
            </StField>
            <StField id="lastName" label="Last name" error={errors.lastName}>
              <TextInput id="lastName" autoComplete="off" value={v.lastName} onChange={set("lastName")} invalid={!!errors.lastName} />
            </StField>
            <StField id="email" label="Email" error={errors.email}>
              <TextInput id="email" type="email" inputMode="email" autoComplete="off" value={v.email} onChange={set("email")} invalid={!!errors.email} />
            </StField>
            <StField id="phone" label="Phone" optional error={errors.phone}>
              <TextInput id="phone" type="tel" inputMode="tel" autoComplete="off" value={v.phone} onChange={set("phone")} invalid={!!errors.phone} />
            </StField>
            <StField id="guestNotes" label="Guest's note" optional error={errors.guestNotes} className="sm:col-span-2">
              <TextArea id="guestNotes" rows={2} value={v.guestNotes} onChange={set("guestNotes")} placeholder="Arrival time, special requests" />
            </StField>
            <StField id="internalNotes" label="Staff note" optional error={errors.internalNotes} hint="Only staff see this." className="sm:col-span-2">
              <TextArea id="internalNotes" rows={2} value={v.internalNotes} onChange={set("internalNotes")} />
            </StField>
            <div className="sm:col-span-2">
              <CheckRow id="sendEmail" label="Email the guest a confirmation" hint="With the trip link, payment link and due time." checked={v.sendEmail} onChange={(sendEmail) => setV((p) => ({ ...p, sendEmail }))} />
            </div>
          </div>
        </Section>
        <FormActions>
          <Button type="submit" disabled={pending || price?.free === false}>
            {pending && <Spinner />} Create Reservation
          </Button>
          <Button asChild variant="ghost">
            <Link href="/st/reservations">Cancel</Link>
          </Button>
        </FormActions>
      </div>
      <aside className="min-w-0 lg:sticky lg:top-20 lg:self-start">
        <Section title="Price" description="Today's rates, fees and taxes. Confirmed at once." flush>
          <div aria-live="polite" className="p-4 text-sm">
            {!v.listingId ? (
              <p className="text-muted-foreground">Choose a listing and dates.</p>
            ) : price?.error ? (
              <p className="text-amber-700 dark:text-amber-400">{price.error}</p>
            ) : price?.quote ? (
              <>
                {price.free === false && <Callout tone="danger" title="Those nights are taken" className="mb-3">Pick other dates; the calendar shows what&apos;s open.</Callout>}
                <PriceLines quote={price.quote} />
              </>
            ) : (
              <p className="text-muted-foreground">Working out the price…</p>
            )}
            {pricing && <Spinner className="mt-2" />}
          </div>
        </Section>
      </aside>
    </form>
  );
}

// ───────────────────────── Status actions ─────────────────────────

const OP_ICONS = { approve: CircleCheck, decline: XCircle, check_in: LogIn, check_out: LogOut, no_show: UserX, cancel: Ban } as const;
const OP_COPY: Record<ReservationOp, { title: string; body: string; reason?: "required" | "optional"; destructive?: boolean }> = {
  approve: { title: "Accept this request?", body: "The stay is confirmed and the guest is emailed. Arrange payment with them directly." },
  decline: { title: "Decline this request?", body: "The nights open again and the guest is emailed.", reason: "optional", destructive: true },
  check_in: { title: "Check the guest in?", body: "Marks the stay as started." },
  check_out: { title: "Check the guest out?", body: "Marks the stay as finished." },
  no_show: { title: "Mark as a no-show?", body: "The guest didn't arrive. The remaining nights open again. Payments stay as recorded.", reason: "optional", destructive: true },
  cancel: { title: "Cancel this reservation?", body: "The nights open again. Payments stay recorded; refund the guest under your policy outside the app.", reason: "required", destructive: true },
};

export function ReservationActions({ id, ops, totalCents = 0, priceToConfirm = false }: { id: string; ops: ReservationOp[]; totalCents?: number; priceToConfirm?: boolean }) {
  const [op, setOp] = useState<ReservationOp | null>(null);
  const [total, setTotal] = useState(priceToConfirm ? "" : (totalCents / 100).toFixed(2));
  const [reason, setReason] = useState("");
  const [notify, setNotify] = useState(true);
  const { submit, pending, errors, setErrors } = useSubmit(() => setOp(null));
  if (!ops.length) return null;
  const c = op ? OP_COPY[op] : null;
  return (
    <>
      {ops.map((o, i) => {
        const Icon = OP_ICONS[o];
        return (
          <Button key={o} size="sm" variant={i === 0 && !OP_COPY[o].destructive ? "default" : OP_COPY[o].destructive ? "ghost" : "outline"} onClick={() => { setReason(""); setTotal(priceToConfirm ? "" : (totalCents / 100).toFixed(2)); setErrors({}); setOp(o); }}>
            <Icon aria-hidden /> {OP_LABELS[o]}
          </Button>
        );
      })}
      {op && c && (
        <FormDialog open onClose={() => setOp(null)} title={c.title} description={c.body} submitLabel={OP_LABELS[op]} pending={pending} formError={errors.form} onSubmit={() => submit(() => reservationOpAction(id, { op, reason, notifyGuest: notify, ...(op === "approve" ? { total } : {}) }))}>
          {op === "approve" && (
            <StField id="total" label="Total for the stay" hint={priceToConfirm ? "The guest asked for dates without a set price. Enter what you're charging, fees and taxes included." : "Change it if you agreed a different price. The difference shows as a line on the booking."} error={errors.total}>
              <DollarInput id="total" value={total} onChange={(e) => setTotal(e.target.value)} invalid={!!errors.total} />
            </StField>
          )}
          {c.reason && (
            <StField id="reason" label={op === "cancel" ? "Reason (the guest sees this)" : "Reason"} optional={c.reason === "optional"} error={errors.reason}>
              <TextInput id="reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} invalid={!!errors.reason} />
            </StField>
          )}
          {op === "cancel" && <CheckRow id="notify" label="Email the guest" checked={notify} onChange={setNotify} />}
        </FormDialog>
      )}
    </>
  );
}

// ───────────────────────── Payments ─────────────────────────

/** Stop the automatic release of an unpaid stay (D-083). */
export function KeepHold({ reservationId }: { reservationId: string }) {
  const [confirm, setConfirm] = useState(false);
  const { submit, pending } = useSubmit(() => setConfirm(false));
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setConfirm(true)}>
        Keep this hold
      </Button>
      {confirm && (
        <ConfirmDialog
          open
          onOpenChange={setConfirm}
          title="Keep this hold?"
          description="This stay will no longer be released automatically if it stays unpaid. You can still cancel it by hand."
          confirmLabel="Keep this hold"
          pending={pending}
          onConfirm={() => submit(() => keepReservationHoldAction(reservationId))}
        />
      )}
    </>
  );
}

export function RecordStayPayment({ reservationId, owedCents, today }: { reservationId: string; owedCents: number; today: string }) {
  const [open, setOpen] = useState(false);
  const blank = { amount: (owedCents / 100).toFixed(2), receivedOn: today, method: "zelle", reference: "", notes: "" };
  const [v, setV] = useState(blank);
  const { submit, pending, errors } = useSubmit(() => setOpen(false));
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => { setV(blank); setOpen(true); }}>
        <Plus aria-hidden /> Record payment
      </Button>
      {open && (
        <FormDialog open onClose={() => setOpen(false)} title="Record a payment" description={`Money you received for this stay. ${formatCents(owedCents)} is still owed.`} submitLabel="Record Payment" pending={pending} formError={errors.form} onSubmit={() => submit(() => recordStayPaymentAction(reservationId, v))}>
          <div className="grid gap-4 sm:grid-cols-2">
            <StField id="amount" label="Amount" error={errors.amount}>
              <DollarInput id="amount" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} invalid={!!errors.amount} />
            </StField>
            <StField id="receivedOn" label="Received on" error={errors.receivedOn}>
              <TextInput id="receivedOn" type="date" max={today} value={v.receivedOn} onChange={(e) => setV({ ...v, receivedOn: e.target.value })} invalid={!!errors.receivedOn} />
            </StField>
            <StField id="method" label="Method" error={errors.method}>
              <NativeSelect id="method" value={v.method} onChange={(e) => setV({ ...v, method: e.target.value })}>
                {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}
              </NativeSelect>
            </StField>
            <StField id="reference" label="Reference" optional error={errors.reference} hint="Check number or transaction ID.">
              <TextInput id="reference" value={v.reference} onChange={(e) => setV({ ...v, reference: e.target.value })} />
            </StField>
          </div>
          <StField id="notes" label="Note" optional error={errors.notes}>
            <TextInput id="notes" value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} />
          </StField>
        </FormDialog>
      )}
    </>
  );
}

export function VoidStayPayment({ paymentId, number }: { paymentId: string; number: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { submit, pending, errors } = useSubmit(() => setOpen(false));
  return (
    <>
      <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setOpen(true)}>Void</Button>
      {open && (
        <FormDialog open onClose={() => setOpen(false)} title={`Void payment ${number}?`} description="For a mistake or a bounced payment. It stays on record as void, and the amount is owed again." submitLabel="Void Payment" pending={pending} formError={errors.form} onSubmit={() => submit(() => voidStayPaymentAction(paymentId, { reason }))}>
          <StField id="reason" label="Reason" error={errors.reason}>
            <TextInput id="reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} invalid={!!errors.reason} />
          </StField>
        </FormDialog>
      )}
    </>
  );
}

// ───────────────────────── Notes and guest ─────────────────────────

export function NotesForm({ reservationId, initial }: { reservationId: string; initial: string }) {
  const [v, setV] = useState(initial);
  const { submit, pending, errors } = useSubmit();
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); submit(() => reservationNotesAction(reservationId, { internalNotes: v })); }} className="grid gap-3 p-4">
      <StField id="internalNotes" label="Staff note" error={errors.internalNotes} hint="Only staff see this.">
        <TextArea id="internalNotes" rows={3} value={v} onChange={(e) => setV(e.target.value)} />
      </StField>
      <div>
        <Button type="submit" size="sm" variant="outline" disabled={pending || v === initial}>{pending && <Spinner />} Save Note</Button>
      </div>
    </form>
  );
}

export function EditGuest({ guest }: { guest: { id: string; firstName: string; lastName: string; email: string; phone: string | null; notes: string | null } }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ firstName: guest.firstName, lastName: guest.lastName, email: guest.email, phone: guest.phone ?? "", notes: guest.notes ?? "" });
  const { submit, pending, errors } = useSubmit(() => setOpen(false));
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((p) => ({ ...p, [k]: e.target.value }));
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Edit</Button>
      {open && (
        <FormDialog open onClose={() => setOpen(false)} title="Edit guest" submitLabel="Save Guest" pending={pending} formError={errors.form} onSubmit={() => submit(() => updateGuestAction(guest.id, v))}>
          <div className="grid gap-4 sm:grid-cols-2">
            <StField id="firstName" label="First name" error={errors.firstName}><TextInput id="firstName" value={v.firstName} onChange={set("firstName")} invalid={!!errors.firstName} /></StField>
            <StField id="lastName" label="Last name" error={errors.lastName}><TextInput id="lastName" value={v.lastName} onChange={set("lastName")} invalid={!!errors.lastName} /></StField>
            <StField id="email" label="Email" error={errors.email}><TextInput id="email" type="email" value={v.email} onChange={set("email")} invalid={!!errors.email} /></StField>
            <StField id="phone" label="Phone" optional error={errors.phone}><TextInput id="phone" type="tel" value={v.phone} onChange={set("phone")} invalid={!!errors.phone} /></StField>
          </div>
          <StField id="notes" label="Notes" optional error={errors.notes} hint="Only staff see this."><TextArea id="notes" rows={3} value={v.notes} onChange={set("notes")} /></StField>
        </FormDialog>
      )}
    </>
  );
}

// ───────────────────────── Messages ─────────────────────────

export type ThreadMessage = { id: string; direction: "from_guest" | "from_host"; body: string; createdAt: Date; sender: string };

const stamp = (d: Date) => new Date(d).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function Thread({ messages, mine }: { messages: { id: string; direction: "from_guest" | "from_host"; body: string; createdAt: Date; sender?: string }[]; mine: "from_guest" | "from_host" }) {
  if (!messages.length) return <p className="px-4 py-6 text-center text-sm text-muted-foreground">No messages yet.</p>;
  return (
    <ol className="space-y-3 p-4" aria-label="Messages">
      {messages.map((m) => {
        const own = m.direction === mine;
        return (
          <li key={m.id} className={`flex ${own ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[85%] rounded-xl px-3 py-2 text-sm ${own ? "bg-foreground text-background" : "border bg-muted/40"}`}>
              <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{m.body}</p>
              <p className={`mt-1 text-xs ${own ? "text-background/70" : "text-muted-foreground"}`}>
                {m.sender ? `${m.sender} · ` : ""}
                {stamp(m.createdAt)}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function ReplyForm({ conversationId }: { conversationId: string }) {
  const [body, setBody] = useState("");
  const { submit, pending, errors } = useSubmit(() => setBody(""));
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); submit(() => sendHostMessageAction(conversationId, { body })); }} className="grid gap-2 border-t p-4">
      <StField id="body" label="Reply" error={errors.body} hint="The guest gets an email with a link to read it.">
        <TextArea id="body" rows={3} value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} invalid={!!errors.body} />
      </StField>
      <div>
        <Button type="submit" size="sm" disabled={pending || !body.trim()}>{pending ? <Spinner /> : <Send aria-hidden />} Send</Button>
      </div>
    </form>
  );
}

export const stayRange = (a: string, b: string) => formatRange(a, b);
