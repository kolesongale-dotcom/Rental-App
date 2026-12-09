"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Send } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { useSubmit } from "@/components/lt/form";
import { findTripAction, guestAccessAction, guestMessageAction, guestSignOutAction, reserveAction, saveTripAction, signAgreementAction } from "@/app/stay/actions";

const input = "h-11 w-full rounded-xl border border-[var(--stay-line-strong)] px-3 aria-[invalid=true]:border-[var(--stay-danger)]";

function Field({ id, label, error, hint, optional, children }: { id: string; label: string; error?: string; hint?: string; optional?: boolean; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
        {optional && <span className="font-normal text-[var(--stay-muted)]"> (optional)</span>}
      </label>
      {children}
      {hint && !error && <p className="text-xs text-[var(--stay-muted)]">{hint}</p>}
      {error && <p id={`${id}-error`} className="text-sm text-[var(--stay-danger)]">{error}</p>}
    </div>
  );
}

const FormError = ({ text }: { text?: string }) => (text ? <p role="alert" className="rounded-xl bg-[var(--stay-danger-soft)] px-3 py-2 text-sm text-[var(--stay-danger)]">{text}</p> : null);

// Adapted from Openfront Rental (MIT): guest checkout.
export function CheckoutForm({ token, signedInAs }: { token: string; signedInAs: string | null }) {
  const router = useRouter();
  const [v, setV] = useState({ firstName: "", lastName: "", email: signedInAs ?? "", phone: "", guestNotes: "", acceptTerms: false, password: "" });
  const set = (k: "firstName" | "lastName" | "email" | "phone" | "guestNotes") => (e: { target: { value: string } }) => setV((p) => ({ ...p, [k]: e.target.value }));
  const { submit, pending, errors } = useSubmit((r) => router.push(String(r.values?.path)), { quiet: true });
  const a = (k: string) => ({ "aria-invalid": !!errors[k], "aria-describedby": errors[k] ? `${k}-error` : undefined });
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); submit(() => reserveAction(token, v)); }} className="grid gap-5">
      <FormError text={errors.form} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="firstName" label="First name" error={errors.firstName}><input id="firstName" autoComplete="given-name" className={input} value={v.firstName} onChange={set("firstName")} {...a("firstName")} /></Field>
        <Field id="lastName" label="Last name" error={errors.lastName}><input id="lastName" autoComplete="family-name" className={input} value={v.lastName} onChange={set("lastName")} {...a("lastName")} /></Field>
        <Field id="email" label="Email" error={errors.email} hint="Your confirmation and trip link go here."><input id="email" type="email" inputMode="email" autoComplete="email" className={input} value={v.email} onChange={set("email")} {...a("email")} /></Field>
        <Field id="phone" label="Mobile phone" optional error={errors.phone}><input id="phone" type="tel" inputMode="tel" autoComplete="tel" className={input} value={v.phone} onChange={set("phone")} {...a("phone")} /></Field>
      </div>
      <Field id="guestNotes" label="Note for the host" optional error={errors.guestNotes}>
        <textarea id="guestNotes" rows={3} className={`${input} h-auto py-2`} value={v.guestNotes} onChange={set("guestNotes")} placeholder="Arrival time, who's coming, questions" maxLength={2000} />
      </Field>
      {signedInAs ? (
        <p className="text-sm text-[var(--stay-muted)]">This trip will be saved to your account ({signedInAs}).</p>
      ) : (
        <Field id="password" label="Password to save this trip to an account" optional error={errors.password} hint="Choose one (10+ characters) to make an account, or enter yours if you have one. Without it, your private trip link still works.">
          <input id="password" type="password" autoComplete="new-password" className={input} value={v.password} onChange={(e) => setV((p) => ({ ...p, password: e.target.value }))} {...a("password")} />
        </Field>
      )}
      <div className="grid gap-1.5">
        <label className="flex items-start gap-3 text-sm">
          <input id="acceptTerms" type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[var(--stay-accent)]" checked={v.acceptTerms} onChange={(e) => setV((p) => ({ ...p, acceptTerms: e.target.checked }))} {...a("acceptTerms")} />
          <span>I agree to the house rules and the cancellation policy shown on this page.</span>
        </label>
        {errors.acceptTerms && <p id="acceptTerms-error" className="text-sm text-[var(--stay-danger)]">{errors.acceptTerms}</p>}
      </div>
      <button type="submit" className="stay-button stay-button-large w-full sm:w-auto" disabled={pending}>
        {pending && <Spinner />} Send request
      </button>
      <p className="text-xs text-[var(--stay-muted)]">No payment now. Your dates are held and we&apos;ll reply within 72 hours.</p>
    </form>
  );
}

export function GuestReply({ token }: { token: string }) {
  const [body, setBody] = useState("");
  const { submit, pending, errors } = useSubmit(() => setBody(""), { quiet: true });
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); submit(() => guestMessageAction(token, { body })); }} className="grid gap-2 border-t border-[var(--stay-line)] p-4">
      <Field id="body" label="Message the host" error={errors.body ?? errors.form}>
        <textarea id="body" rows={3} maxLength={4000} className={`${input} h-auto py-2`} value={body} onChange={(e) => setBody(e.target.value)} aria-invalid={!!errors.body} />
      </Field>
      <div>
        <button type="submit" className="stay-button" disabled={pending || !body.trim()}>{pending ? <Spinner /> : <Send className="size-4" aria-hidden />} Send</button>
      </div>
    </form>
  );
}

export function FindTripForm() {
  const [v, setV] = useState({ code: "", email: "" });
  const [sent, setSent] = useState(false);
  const { submit, pending, errors } = useSubmit(() => setSent(true), { quiet: true });
  if (sent)
    return (
      <div role="status" className="rounded-xl bg-[var(--stay-ok-soft)] p-4 text-sm">
        <p className="font-medium">Check your email.</p>
        <p className="mt-1 text-[var(--stay-ink-2)]">If that code and email match a booking, we just sent the trip link. It can take a minute to arrive.</p>
      </div>
    );
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); submit(() => findTripAction(v)); }} className="grid gap-4">
      <FormError text={errors.form} />
      <Field id="code" label="Confirmation code" error={errors.code} hint="8 characters, starts with R.">
        <input id="code" autoComplete="off" autoCapitalize="characters" spellCheck={false} className={`${input} font-mono uppercase`} value={v.code} onChange={(e) => setV({ ...v, code: e.target.value })} aria-invalid={!!errors.code} maxLength={12} />
      </Field>
      <Field id="email" label="Email you booked with" error={errors.email}>
        <input id="email" type="email" inputMode="email" autoComplete="email" className={input} value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} aria-invalid={!!errors.email} />
      </Field>
      <button type="submit" className="stay-button w-full sm:w-auto" disabled={pending}>{pending && <Spinner />} Email me the link</button>
    </form>
  );
}

export function SignAgreementForm({ token, version, suggested, withDocument = false }: { token: string; version: number; suggested: string; withDocument?: boolean }) {
  const [v, setV] = useState({ signerName: "", agree: false });
  const { submit, pending, errors } = useSubmit(undefined, { quiet: true });
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); submit(() => signAgreementAction(token, { ...v, version })); }} className="grid gap-4">
      <FormError text={errors.form} />
      <Field id="signerName" label="Full name" error={errors.signerName} hint={`For example: ${suggested}`}>
        <input id="signerName" autoComplete="name" className={`${input} stay-display text-xl`} value={v.signerName} onChange={(e) => setV({ ...v, signerName: e.target.value })} aria-invalid={!!errors.signerName} maxLength={120} />
      </Field>
      <div className="grid gap-1.5">
        <label className="flex items-start gap-3 text-sm">
          <input id="agree" type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[var(--stay-accent)]" checked={v.agree} onChange={(e) => setV({ ...v, agree: e.target.checked })} aria-invalid={!!errors.agree} />
          <span>I have read this agreement{withDocument ? ", including the attached document," : ""} and agree to it. Typing my name is my signature.</span>
        </label>
        {errors.agree && <p className="text-sm text-[var(--stay-danger)]">{errors.agree}</p>}
      </div>
      <button type="submit" className="stay-button w-full sm:w-auto" disabled={pending}>{pending && <Spinner />} Sign agreement</button>
    </form>
  );
}

/** Sign in or make an account on the booking site (D-085). With `tripToken`, that trip is saved to it too. */
export function AccountForm({ tripToken, defaultEmail = "" }: { tripToken?: string; defaultEmail?: string }) {
  const router = useRouter();
  const [v, setV] = useState({ email: defaultEmail, password: "", mode: "sign_in" as "sign_in" | "create" });
  const { submit, pending, errors } = useSubmit(() => router.refresh(), { quiet: true });
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); submit(() => guestAccessAction(v, tripToken)); }} className="grid gap-4">
      <FormError text={errors.form} />
      <fieldset className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <legend className="sr-only">Do you have an account?</legend>
        <label className="flex items-center gap-2"><input type="radio" name="mode" checked={v.mode === "sign_in"} onChange={() => setV((p) => ({ ...p, mode: "sign_in" }))} />I have an account</label>
        <label className="flex items-center gap-2"><input type="radio" name="mode" checked={v.mode === "create"} onChange={() => setV((p) => ({ ...p, mode: "create" }))} />Make an account</label>
      </fieldset>
      <Field id="acct-email" label="Email" error={errors.email}>
        <input id="acct-email" type="email" autoComplete="email" className={input} value={v.email} onChange={(e) => setV((p) => ({ ...p, email: e.target.value }))} aria-invalid={!!errors.email} />
      </Field>
      <Field id="acct-password" label="Password" error={errors.password} hint={v.mode === "create" ? "At least 10 characters." : undefined}>
        <input id="acct-password" type="password" autoComplete={v.mode === "create" ? "new-password" : "current-password"} className={input} value={v.password} onChange={(e) => setV((p) => ({ ...p, password: e.target.value }))} aria-invalid={!!errors.password} />
      </Field>
      <button type="submit" className="stay-button w-full sm:w-auto" disabled={pending}>{pending && <Spinner />} {v.mode === "create" ? "Make account" : "Sign in"}{tripToken ? " and save this trip" : ""}</button>
    </form>
  );
}

export function SaveTripButton({ tripToken }: { tripToken: string }) {
  const router = useRouter();
  const { submit, pending, errors } = useSubmit(() => router.refresh(), { quiet: true });
  return (
    <div className="grid gap-2">
      <FormError text={errors.form} />
      <button type="button" className="stay-button w-full sm:w-auto" disabled={pending} onClick={() => submit(() => saveTripAction(tripToken))}>{pending && <Spinner />} Save to my account</button>
    </div>
  );
}

export function SignOutButton() {
  const router = useRouter();
  const { submit, pending } = useSubmit(() => router.refresh(), { quiet: true });
  return <button type="button" className="stay-button stay-button-quiet" disabled={pending} onClick={() => submit(() => guestSignOutAction())}>{pending && <Spinner />} Sign out</button>;
}
