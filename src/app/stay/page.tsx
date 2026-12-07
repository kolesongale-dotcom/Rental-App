import Link from "next/link";
import { BedDouble, Bath, Users, Zap } from "lucide-react";
import { formatCents } from "@/lib/money";
import { publishedListings } from "@/server/stay/site";

export const dynamic = "force-dynamic";

// Adapted from Openfront Rental (MIT): storefront home.
export default async function StayHome() {
  const { company, listings } = await publishedListings();
  const name = company?.guestSiteName || company?.name || "Stays";
  return (
    <div className="stay-shell">
      <section className="py-12 sm:py-16">
        <p className="stay-overline">Book direct</p>
        <h1 className="stay-display stay-h1 mt-3 max-w-3xl">Stay with {name}</h1>
        <p className="mt-4 max-w-xl text-lg text-[var(--stay-ink-2)]">Pick a place and your dates. You&apos;ll see the full price, fees and taxes before you book.</p>
      </section>
      {listings.length ? (
        <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {listings.map((l) => (
            <li key={l.id}>
              <Link href={`/stay/${l.slug}`} className="stay-card group block overflow-hidden transition-shadow hover:shadow-[var(--stay-shadow)]">
                <div aria-hidden className="flex aspect-[4/3] items-end bg-[var(--stay-paper-3)] p-5">
                  <span className="stay-display text-6xl text-[var(--stay-ink-2)] opacity-60">{l.title.slice(0, 1)}</span>
                </div>
                <div className="p-5">
                  <p className="text-sm text-[var(--stay-muted)]">{l.place}</p>
                  <h2 className="stay-display mt-1 text-2xl group-hover:underline">{l.title}</h2>
                  {l.subtitle && <p className="mt-1 line-clamp-2 text-sm text-[var(--stay-ink-2)]">{l.subtitle}</p>}
                  <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-[var(--stay-ink-2)]">
                    <span className="inline-flex items-center gap-1.5"><Users className="size-4" aria-hidden />Sleeps {l.sleeps}</span>
                    <span className="inline-flex items-center gap-1.5"><BedDouble className="size-4" aria-hidden />{l.bedrooms === 0 ? "Studio" : `${l.bedrooms} bedroom${l.bedrooms === 1 ? "" : "s"}`}</span>
                    <span className="inline-flex items-center gap-1.5"><Bath className="size-4" aria-hidden />{l.baths} bath{l.baths === 1 ? "" : "s"}</span>
                  </p>
                  <p className="mt-4 flex items-baseline justify-between gap-3">
                    <span><span className="text-lg font-semibold">{formatCents(l.fromCents)}</span> <span className="text-sm text-[var(--stay-muted)]">/ night</span></span>
                    {l.instant && <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--stay-ink-2)]"><Zap className="size-3.5" aria-hidden />Instant book</span>}
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="stay-card p-10 text-center">
          <h2 className="stay-display text-2xl">Nothing to book right now</h2>
          <p className="mt-2 text-[var(--stay-muted)]">Please check back soon.</p>
        </div>
      )}
    </div>
  );
}
