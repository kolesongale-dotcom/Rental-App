import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { formatRange } from "@/lib/dates";
import { timeText } from "@/lib/stays/listing";
import { getCheckout } from "@/server/stay/site";
import { PriceLines } from "@/components/st/price-lines";
import { RulesList } from "@/components/stay/rules";
import { CheckoutForm } from "@/components/stay/guest-forms";
import { getGuestAccount } from "@/lib/auth/guest-session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Checkout", referrer: "no-referrer", robots: { index: false, follow: false } };

const guestsText = (a: number, c: number, p: number) => [`${a} adult${a === 1 ? "" : "s"}`, c ? `${c} child${c === 1 ? "" : "ren"}` : "", p ? `${p} pet${p === 1 ? "" : "s"}` : ""].filter(Boolean).join(", ");
const clock = (d: Date) => d.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });

function Gone({ title, body, href, cta }: { title: string; body: string; href: string; cta: string }) {
  return (
    <div className="stay-shell max-w-xl py-16 text-center">
      <h1 className="stay-display stay-h2">{title}</h1>
      <p className="mt-3 text-[var(--stay-ink-2)]">{body}</p>
      <Link href={href} className="stay-button mt-6">{cta}</Link>
    </div>
  );
}

// Adapted from Openfront Rental (MIT): checkout.
export default async function CheckoutPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const c = await getCheckout(token);
  const account = await getGuestAccount();
  if (!c) return <Gone title="This checkout link isn't valid" body="Start again from the place you want to book." href="/stay" cta="See places" />;
  if (c.state === "used") return <Gone title="Already booked" body="This quote was used to book. Your confirmation email has the trip link; you can also have it sent again." href="/stay/trips" cta="Find my trip" />;
  if (c.state === "expired") return <Gone title="This price has expired" body="Prices are held for 30 minutes. Pick your dates again to get a fresh one." href={`/stay/${c.listing.slug}`} cta="Back to the listing" />;
  const l = c.listing;
  return (
    <div className="stay-shell">
      <Link href={`/stay/${l.slug}`} className="mt-6 inline-flex items-center gap-1.5 text-sm text-[var(--stay-muted)] hover:text-[var(--stay-ink)]"><ArrowLeft className="size-4" aria-hidden />Change dates</Link>
      <h1 className="stay-display stay-h2 mt-4">Request these dates</h1>
      <p className="mt-2 text-[var(--stay-ink-2)]">This price is held until {clock(c.expiresAt)}.</p>
      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <section className="stay-card min-w-0 p-5 sm:p-6" aria-labelledby="who">
          <h2 id="who" className="text-lg font-semibold">Your details</h2>
          <div className="mt-4"><CheckoutForm token={token} signedInAs={account?.email ?? null} /></div>
        </section>
        <aside className="min-w-0 space-y-6 lg:sticky lg:top-24 lg:self-start">
          <section className="stay-card p-5" aria-labelledby="trip">
            <p className="stay-overline">{l.place}</p>
            <h2 id="trip" className="stay-display mt-1 text-2xl">{l.title}</h2>
            <dl className="mt-4 grid gap-2 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-[var(--stay-muted)]">Dates</dt><dd className="text-right">{formatRange(c.checkIn, c.checkOut)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-[var(--stay-muted)]">Check-in / out</dt><dd className="text-right">{timeText(l.checkInTime)} · {timeText(l.checkOutTime)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-[var(--stay-muted)]">Guests</dt><dd className="text-right">{guestsText(c.adults, c.children, c.pets)}</dd></div>
            </dl>
            {!c.price.priceToConfirm && <PriceLines quote={c.price} className="mt-4 border-[var(--stay-line)] bg-[var(--stay-surface)]" />}
            {c.price.priceToConfirm ? <p className="mt-3 text-sm font-semibold">Price to be confirmed. We&apos;ll tell you the total when we reply.</p> : c.price.approx ? <p className="mt-3 text-xs text-[var(--stay-muted)]">Approximate: part of a set price period. We&apos;ll confirm the total when we reply.</p> : null}
            <p className="mt-3 text-xs text-[var(--stay-muted)]">Your dates are held while we look at your request. We&apos;ll reply within 72 hours. No payment now: once we accept, we arrange payment with you.</p>
          </section>
          {(c.policy || l.houseRules.length > 0) && (
            <section className="stay-card p-5 text-sm" aria-labelledby="terms">
              <h2 id="terms" className="font-semibold">Rules and cancellation</h2>
              {c.policy && <p className="mt-2"><span className="font-medium">{c.policy.name}:</span> {c.policy.summary}</p>}
              {c.policy?.fullTerms && <details className="mt-2"><summary className="cursor-pointer text-[var(--stay-ink-2)] underline">Full terms</summary><p className="mt-2 whitespace-pre-line text-[var(--stay-ink-2)]">{c.policy.fullTerms}</p></details>}
              {l.houseRules.length > 0 && <><h3 className="mt-4 font-medium">House rules</h3><RulesList rules={l.houseRules} className="mt-1" /></>}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
