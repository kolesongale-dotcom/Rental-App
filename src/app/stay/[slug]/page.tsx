import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Bath, BedDouble, Check, Clock, Users } from "lucide-react";
import { formatCents } from "@/lib/money";
import { stayLengthText, timeText } from "@/lib/stays/listing";
import { getPublicListing } from "@/server/stay/site";
import { RulesList } from "@/components/stay/rules";
import { BookingPanel } from "@/components/stay/booking-panel";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const p = await getPublicListing((await params).slug);
  return { title: p?.listing.title ?? "Not found" };
}

// Adapted from Openfront Rental (MIT): listing page with booking panel.
export default async function StayListingPage({ params }: { params: Promise<{ slug: string }> }) {
  const p = await getPublicListing((await params).slug);
  if (!p) notFound();
  const l = p.listing;
  return (
    <div className="stay-shell">
      <Link href="/stay" className="mt-6 inline-flex items-center gap-1.5 text-sm text-[var(--stay-muted)] hover:text-[var(--stay-ink)]"><ArrowLeft className="size-4" aria-hidden />All places</Link>
      <header className="mt-6">
        <p className="stay-overline">{l.place}</p>
        <h1 className="stay-display stay-h1 mt-2">{l.title}</h1>
        {l.subtitle && <p className="mt-3 max-w-2xl text-lg text-[var(--stay-ink-2)]">{l.subtitle}</p>}
        <p className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-[var(--stay-ink-2)]">
          <span className="inline-flex items-center gap-1.5"><Users className="size-4" aria-hidden />Sleeps {l.sleeps}</span>
          <span className="inline-flex items-center gap-1.5"><BedDouble className="size-4" aria-hidden />{l.bedrooms === 0 ? "Studio" : `${l.bedrooms} bedroom${l.bedrooms === 1 ? "" : "s"}`}</span>
          <span className="inline-flex items-center gap-1.5"><Bath className="size-4" aria-hidden />{l.baths} bath{l.baths === 1 ? "" : "s"}</span>
        </p>
      </header>
      <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0 space-y-10">
          {l.description && (
            <section>
              <h2 className="stay-display stay-h2">About this place</h2>
              <div className="mt-4 max-w-prose whitespace-pre-line text-[var(--stay-ink-2)]">{l.description}</div>
            </section>
          )}
          {l.amenities.length > 0 && (
            <section>
              <h2 className="stay-display stay-h2">What&apos;s here</h2>
              <ul className="mt-4 grid gap-2 sm:grid-cols-2">
                {l.amenities.map((a) => <li key={a} className="flex items-center gap-2"><Check className="size-4 shrink-0 text-[var(--stay-muted)]" aria-hidden />{a}</li>)}
              </ul>
            </section>
          )}
          <section>
            <h2 className="stay-display stay-h2">Good to know</h2>
            <dl className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="stay-card p-4"><dt className="stay-overline flex items-center gap-1.5"><Clock className="size-3.5" aria-hidden />Check-in / out</dt><dd className="mt-1">From {timeText(l.checkInTime)} · by {timeText(l.checkOutTime)}</dd></div>
              <div className="stay-card p-4"><dt className="stay-overline">Length of stay</dt><dd className="mt-1">{stayLengthText(l.minStay, l.maxStay)}</dd></div>
              {l.depositCents > 0 && <div className="stay-card p-4"><dt className="stay-overline">Security deposit</dt><dd className="mt-1">{formatCents(l.depositCents)}, refundable</dd></div>}
              <div className="stay-card p-4"><dt className="stay-overline">Cancellation</dt><dd className="mt-1">{l.policy ? <><span className="font-medium">{l.policy.name}.</span> {l.policy.summary}</> : "Ask the host."}</dd></div>
            </dl>
            {l.houseRules.length > 0 && (
              <div className="mt-6">
                <h3 className="font-semibold">House rules</h3>
                <RulesList rules={l.houseRules} className="mt-2" />
              </div>
            )}
          </section>
        </div>
        <aside className="min-w-0 lg:sticky lg:top-24 lg:self-start">
          <BookingPanel slug={l.slug} today={p.today} taken={p.taken} fromCents={l.fromCents} minStay={l.minStay} sleeps={l.sleeps} instant={l.instant} />
        </aside>
      </div>
    </div>
  );
}
