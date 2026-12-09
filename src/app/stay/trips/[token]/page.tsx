import type { Metadata } from "next";
import Link from "next/link";
import { FileSignature, CalendarDays, CircleCheck, Clock, ExternalLink, Hourglass, MapPin, XCircle } from "lucide-react";
import { formatRange } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { timeText } from "@/lib/stays/listing";
import { getTrip, type Trip } from "@/server/stay/site";
import { Thread } from "@/components/st/reservation-widgets";
import { RulesList } from "@/components/stay/rules";
import { AccountForm, GuestReply, SaveTripButton } from "@/components/stay/guest-forms";
import { noticeTime } from "@/components/notices/format";
import { getGuestAccount } from "@/lib/auth/guest-session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your trip", referrer: "no-referrer", robots: { index: false, follow: false } };

const day = (s: string) => new Date(`${s}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric" });
function depositText(d: Trip["deposit"], amount: number) {
  const a = formatCents(amount);
  switch (d?.status) {
    case "received": return `Your ${a} refundable security deposit was received. It's returned after check-out.`;
    case "released": return `Your ${a} security deposit was returned.`;
    case "partially_kept": return `${formatCents(d.keptCents)} of your ${a} deposit was kept (${d.keptReason}); the rest was returned.`;
    case "kept": return `Your ${a} deposit was kept: ${d.keptReason}`;
    case "cancelled": return `No security deposit is due.`;
    default: return `Plus a ${a} refundable security deposit, handled by the host.`;
  }
}
const when = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function StatusBanner({ t }: { t: Trip }) {
  const s = {
    pending: { icon: Hourglass, tone: "bg-[var(--stay-warn-soft)]", title: "Request sent", body: "Your dates are held. We'll reply within 72 hours. Nothing is owed until we accept, and then we'll arrange payment with you." },
    confirmed: { icon: CircleCheck, tone: "bg-[var(--stay-ok-soft)]", title: "You're booked", body: "See you soon. Your stay details and payment are below." },
    in_stay: { icon: CircleCheck, tone: "bg-[var(--stay-ok-soft)]", title: "Enjoy your stay", body: "Message the host below if you need anything." },
    completed: { icon: CircleCheck, tone: "bg-[var(--stay-paper-2)]", title: "Thanks for staying", body: "We hope to see you again." },
    cancelled: { icon: XCircle, tone: "bg-[var(--stay-danger-soft)]", title: "This stay was cancelled", body: t.cancelReason ?? "Contact the host with any questions." },
    declined: { icon: XCircle, tone: "bg-[var(--stay-danger-soft)]", title: "The host couldn't accept this request", body: t.cancelReason ?? "You weren't charged. Try other dates." },
    no_show: { icon: XCircle, tone: "bg-[var(--stay-danger-soft)]", title: "Marked as a no-show", body: "Contact the host with any questions." },
  }[t.status];
  const Icon = s.icon;
  return (
    <div role="status" className={`flex gap-3 rounded-2xl p-4 ${s.tone}`}>
      <Icon className="mt-0.5 size-5 shrink-0" aria-hidden />
      <div>
        <p className="font-semibold">{s.title}</p>
        <p className="text-sm text-[var(--stay-ink-2)]">{s.body}</p>
      </div>
    </div>
  );
}

// Adapted from Openfront Rental (MIT): guest trip page.
export default async function TripPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await getTrip(token);
  const me = await getGuestAccount();
  if (!t)
    return (
      <div className="stay-shell max-w-xl py-16 text-center">
        <h1 className="stay-display stay-h2">This trip link isn&apos;t valid</h1>
        <p className="mt-3 text-[var(--stay-ink-2)]">Check the link in your email, or have it sent again.</p>
        <Link href="/stay/trips" className="stay-button mt-6">Find my trip</Link>
      </div>
    );
  const m = t.money;
  const open = t.status === "confirmed" || t.status === "in_stay";
  const owes = open && m.balanceCents > 0;
  return (
    <div className="stay-shell max-w-5xl">
      <header className="mt-8">
        <p className="stay-overline">Confirmation <span className="font-mono tracking-normal">{t.code}</span></p>
        <h1 className="stay-display stay-h2 mt-2">{t.listing.title}</h1>
        <p className="mt-1 text-[var(--stay-ink-2)]">{formatRange(t.checkIn, t.checkOut)} · {t.nights} night{t.nights === 1 ? "" : "s"}</p>
      </header>
      <div className="mt-6"><StatusBanner t={t} /></div>
      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <section className="stay-card p-5" aria-labelledby="stay-h">
            <h2 id="stay-h" className="text-lg font-semibold">Your stay</h2>
            <dl className="mt-4 grid gap-4 sm:grid-cols-2">
              <div><dt className="stay-overline flex items-center gap-1.5"><CalendarDays className="size-3.5" aria-hidden />Check-in</dt><dd className="mt-1">{day(t.checkIn)}, from {timeText(t.listing.checkInTime)}</dd></div>
              <div><dt className="stay-overline flex items-center gap-1.5"><CalendarDays className="size-3.5" aria-hidden />Check-out</dt><dd className="mt-1">{day(t.checkOut)}, by {timeText(t.listing.checkOutTime)}</dd></div>
              <div><dt className="stay-overline">Guests</dt><dd className="mt-1">{[`${t.adults} adult${t.adults === 1 ? "" : "s"}`, t.children ? `${t.children} child${t.children === 1 ? "" : "ren"}` : "", t.pets ? `${t.pets} pet${t.pets === 1 ? "" : "s"}` : ""].filter(Boolean).join(", ")}</dd></div>
              <div>
                <dt className="stay-overline flex items-center gap-1.5"><MapPin className="size-3.5" aria-hidden />Address</dt>
                <dd className="mt-1">{t.address ? <>{t.address.address1}{t.address.address2 ? `, ${t.address.address2}` : ""}<br />{t.address.city}, {t.address.state} {t.address.zip}</> : <span className="text-[var(--stay-muted)]">{t.place}. The full address shows once the stay is confirmed.</span>}</dd>
              </div>
            </dl>
            {t.listing.houseRules.length > 0 && <details className="mt-5 text-sm"><summary className="cursor-pointer font-medium">House rules</summary><RulesList rules={t.listing.houseRules} className="mt-2" /></details>}
            {t.policy && <p className="mt-3 text-sm"><span className="font-medium">Cancellation ({t.policy.name}):</span> <span className="text-[var(--stay-ink-2)]">{t.policy.summary}</span></p>}
          </section>

          <section className="stay-card overflow-hidden" aria-labelledby="msg-h">
            <h2 id="msg-h" className="border-b border-[var(--stay-line)] px-5 py-4 text-lg font-semibold">Messages</h2>
            <Thread messages={t.messages.map((x) => ({ ...x, sender: x.direction === "from_host" ? t.host.name : "You" }))} mine="from_guest" />
            {t.status !== "cancelled" && t.status !== "declined" && <GuestReply token={token} />}
          </section>

          {t.updates.length > 0 && (
            <section className="stay-card overflow-hidden" aria-labelledby="upd-h">
              <h2 id="upd-h" className="border-b border-[var(--stay-line)] px-5 py-4 text-lg font-semibold">Emails we&apos;ve sent you</h2>
              <ul className="divide-y divide-[var(--stay-line)]">
                {t.updates.map((u) => (
                  <li key={u.id}>
                    <details className="group px-5 py-3">
                      <summary className="flex cursor-pointer list-none items-baseline justify-between gap-3">
                        <span className="text-sm font-medium">{u.title}</span>
                        <span className="shrink-0 text-xs text-[var(--stay-ink-2)] tabular-nums">{noticeTime(u.createdAt)}</span>
                      </summary>
                      <p className="mt-2 text-sm whitespace-pre-line text-[var(--stay-ink-2)]">{u.body}</p>
                    </details>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <aside className="min-w-0 space-y-6 lg:sticky lg:top-24 lg:self-start">
          {t.agreement && (
            <section className={`stay-card p-5 ${t.agreement.status === "pending" && open ? "stay-card-raised" : ""}`} aria-labelledby="agr-h">
              <h2 id="agr-h" className="flex items-center gap-2 text-lg font-semibold"><FileSignature className="size-5" aria-hidden />Rental agreement</h2>
              {t.agreement.status === "signed" ? (
                <p className="mt-2 flex items-center gap-1.5 text-sm text-[var(--stay-ok)]"><CircleCheck className="size-4" aria-hidden />Signed by {t.agreement.signerName}</p>
              ) : (
                <p className="mt-2 text-sm text-[var(--stay-ink-2)]">{open ? "Please read and sign it before you arrive." : "Not signed."}</p>
              )}
              <Link href={`/stay/trips/${token}/agreement`} className={`stay-button mt-4 w-full ${t.agreement.status === "signed" || !open ? "stay-button-quiet" : ""}`}>{t.agreement.status === "pending" && open ? "Read and sign" : "Read the agreement"}</Link>
            </section>
          )}
          <section className="stay-card p-5" aria-labelledby="pay-h">
            <h2 id="pay-h" className="text-lg font-semibold">Payment</h2>
            <dl className="mt-3 divide-y divide-[var(--stay-line)] text-sm">
              <div className="flex justify-between gap-3 py-2"><dt>{t.nights} night{t.nights === 1 ? "" : "s"}</dt><dd className="tabular-nums">{formatCents(m.nightsCents)}</dd></div>
              {m.other.map((l, i) => <div key={i} className="flex justify-between gap-3 py-2"><dt>{l.description}</dt><dd className="tabular-nums">{formatCents(l.amountCents)}</dd></div>)}
              <div className="flex justify-between gap-3 py-2 font-semibold"><dt>Total</dt><dd className="tabular-nums">{formatCents(m.totalCents)}</dd></div>
              {m.paidCents > 0 && <div className="flex justify-between gap-3 py-2"><dt>Paid</dt><dd className="tabular-nums">−{formatCents(m.paidCents)}</dd></div>}
              {open && <div className="flex justify-between gap-3 py-2 font-semibold"><dt>Still owed</dt><dd className="tabular-nums">{formatCents(Math.max(0, m.balanceCents))}</dd></div>}
            </dl>
            {m.depositCents > 0 && <p className="mt-2 text-xs text-[var(--stay-muted)]">{depositText(t.deposit, m.depositCents)}</p>}
            {owes && m.paymentDueAt && <p className="mt-3 flex items-center gap-1.5 text-sm"><Clock className="size-4" aria-hidden />Due by {when(m.paymentDueAt)}</p>}
            {owes && m.paymentLinkUrl && (
              <a href={m.paymentLinkUrl} target="_blank" rel="noopener noreferrer" className="stay-button mt-4 w-full">Pay {formatCents(m.balanceCents)} <ExternalLink className="size-4" aria-hidden /><span className="sr-only">(opens the host&apos;s payment page)</span></a>
            )}
            {owes && !m.paymentLinkUrl && <p className="mt-3 text-sm text-[var(--stay-ink-2)]">The host will tell you how to pay. Message them below if you haven&apos;t heard.</p>}
            {open && m.balanceCents <= 0 && <p className="mt-3 flex items-center gap-1.5 text-sm text-[var(--stay-ok)]"><CircleCheck className="size-4" aria-hidden />Paid in full</p>}
            {owes && <p className="mt-2 text-xs text-[var(--stay-muted)]">Payments show here once the host records them.</p>}
          </section>
          <section className="stay-card p-5 text-sm" aria-labelledby="host-h">
            <h2 id="host-h" className="font-semibold">Your host</h2>
            <p className="mt-1">{t.host.name}</p>
            {t.host.phone && <p><a className="hover:underline" href={`tel:${t.host.phone.replace(/\D/g, "")}`}>{t.host.phone}</a></p>}
            {t.host.email && <p><a className="break-all hover:underline" href={`mailto:${t.host.email}`}>{t.host.email}</a></p>}
          </section>
          <section className="stay-card p-5 text-sm" aria-labelledby="acct-h">
            <h2 id="acct-h" className="font-semibold">Your account</h2>
            {t.accountId && me?.accountId === t.accountId ? (
              <p className="mt-1">Saved to your account. <Link className="sr-link" href="/stay/account">See all your trips</Link></p>
            ) : t.accountId ? (
              <p className="mt-1">This trip is saved to an account. <Link className="sr-link" href="/stay/account">Sign in</Link> to see all your trips.</p>
            ) : me ? (
              <div className="mt-2 grid gap-2"><p>Signed in as {me.email}.</p><SaveTripButton tripToken={token} /></div>
            ) : (
              <div className="mt-2 grid gap-3"><p className="text-[var(--stay-muted)]">Optional: keep your trips together behind a password. This link keeps working either way.</p><AccountForm tripToken={token} defaultEmail={t.guest.email} /></div>
            )}
          </section>
          <p className="text-xs text-[var(--stay-muted)]">Keep this link private: anyone with it can see this trip and message the host.</p>
        </aside>
      </div>
    </div>
  );
}
