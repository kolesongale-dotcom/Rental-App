import Link from "next/link";
import { Bath, BedDouble, Dog, ImageOff, Users } from "lucide-react";
import { formatCents } from "@/lib/money";
import { addDays, formatISODate, type ISODate } from "@/lib/dates";
import { searchUnits } from "@/server/stay/site";

export const dynamic = "force-dynamic";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

// D-085 step 3: search by dates and guests, then one card per unit (layout after Kamra's home page).
export default async function StayHome({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { company, units, search, today, total } = await searchUnits(await searchParams);
  const name = company?.guestSiteName || company?.name || "Stays";
  const filtered = !!search && (search.dated || search.guests > 0);
  return (
    <div className="stay-shell pt-6">
      <h1 className="stay-display stay-h1">Stay with {name}</h1>
      <p className="mt-1 text-[var(--stay-muted)]">Pick your dates to see what&apos;s free. Send a request and we&apos;ll reply within 72 hours.</p>

      {today && search && (
        <form action="/stay" method="get" className="stay-card mt-5 grid grid-cols-2 gap-3 p-4 lg:grid-cols-[1fr_1fr_7rem_7rem_auto] lg:items-end" aria-label="Search">
          <label className="grid min-w-0 gap-1 text-sm font-semibold">
            Check in
            <input type="date" name="checkIn" min={today} defaultValue={search.checkIn} className="h-10 w-full min-w-0 rounded border border-[var(--stay-line-strong)] px-2 font-normal" />
          </label>
          <label className="grid min-w-0 gap-1 text-sm font-semibold">
            Check out
            <input type="date" name="checkOut" min={addDays(today as ISODate, 1)} defaultValue={search.checkOut} className="h-10 w-full min-w-0 rounded border border-[var(--stay-line-strong)] px-2 font-normal" />
          </label>
          <label className="grid min-w-0 gap-1 text-sm font-semibold">
            Adults
            <input type="number" name="adults" min={1} max={30} defaultValue={search.adults} className="h-10 w-full min-w-0 rounded border border-[var(--stay-line-strong)] px-2 font-normal" />
          </label>
          <label className="grid min-w-0 gap-1 text-sm font-semibold">
            Children
            <input type="number" name="children" min={0} max={30} defaultValue={search.children} className="h-10 w-full min-w-0 rounded border border-[var(--stay-line-strong)] px-2 font-normal" />
          </label>
          <div className="col-span-2 flex gap-2 lg:col-span-1">
            <button type="submit" className="stay-button flex-1 lg:flex-none">Search</button>
            {filtered && <Link href="/stay" className="stay-button stay-button-quiet">Clear</Link>}
          </div>
        </form>
      )}

      <h2 id="units" className="sr-bar mt-6 scroll-mt-4">
        {filtered
          ? `${plural(units.length, "rental")} ${search?.dated ? `free ${formatISODate(search.checkIn as ISODate)} – ${formatISODate(search.checkOut as ISODate)}` : "found"}${search && search.guests ? ` for ${plural(search.guests, "guest")}` : ""}`
          : "Our rentals"}
      </h2>

      {units.length ? (
        <ul className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {units.map((u) => {
            const href = search?.dated ? `/stay/${u.slug}?checkIn=${search.checkIn}&checkOut=${search.checkOut}` : `/stay/${u.slug}`;
            return (
              <li key={u.id} className="stay-card flex flex-col overflow-hidden">
                <Link href={href} className="block aspect-[4/3] bg-[var(--stay-paper-3)]" tabIndex={-1} aria-hidden>
                  {u.photoId ? (
                    // eslint-disable-next-line @next/next/no-img-element -- photos are already resized to 2000px JPEGs on upload
                    <img src={`/stay/photos/${u.photoId}`} alt="" loading="lazy" className="size-full object-cover" />
                  ) : (
                    <span className="flex size-full items-center justify-center text-[var(--stay-faint)]"><ImageOff className="size-10" /></span>
                  )}
                </Link>
                <div className="flex flex-1 flex-col p-4">
                  <h3 className="text-lg leading-snug"><Link href={href} className="text-[var(--sr-title)] hover:underline">{u.title}</Link></h3>
                  <p className="text-sm text-[var(--stay-muted)]">{u.place}</p>
                  <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm">
                    <div className="flex items-center gap-1.5"><Users className="size-4 text-[var(--stay-muted)]" aria-hidden /><dt className="sr-only">Guests</dt><dd>Sleeps {u.sleeps}</dd></div>
                    <div className="flex items-center gap-1.5"><BedDouble className="size-4 text-[var(--stay-muted)]" aria-hidden /><dt className="sr-only">Bedrooms</dt><dd>{u.bedrooms === 0 ? "Studio" : plural(u.bedrooms, "bed")}</dd></div>
                    <div className="flex items-center gap-1.5"><Bath className="size-4 text-[var(--stay-muted)]" aria-hidden /><dt className="sr-only">Bathrooms</dt><dd>{plural(u.baths, "bath")}</dd></div>
                    <div className="flex items-center gap-1.5"><Dog className="size-4 text-[var(--stay-muted)]" aria-hidden /><dt>Pets:</dt><dd className="font-semibold">{u.pets ? "Yes" : "No"}</dd></div>
                  </dl>
                  <div className="mt-auto flex items-end justify-between gap-3 pt-4">
                    <p className="text-sm">
                      {u.price ? (
                        u.price.toConfirm ? <span className="text-[var(--stay-muted)]">Price to be confirmed</span> : <><span className="text-lg font-semibold">{formatCents(u.price.totalCents)}</span> <span className="text-[var(--stay-muted)]">{u.price.approx ? "approx. " : ""}total</span></>
                      ) : u.note ? (
                        <span className="text-[var(--stay-muted)]">{u.note}</span>
                      ) : u.fromCents !== null ? (
                        <>from <span className="text-lg font-semibold">{formatCents(u.fromCents)}</span> <span className="text-[var(--stay-muted)]">/ night</span></>
                      ) : (
                        <span className="text-[var(--stay-muted)]">Price on request</span>
                      )}
                    </p>
                    <Link href={href} className="stay-button shrink-0" aria-label={`View ${u.title}`}>View</Link>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="stay-card mt-4 p-8 text-center">
          <h3 className="text-lg font-semibold">{total ? "Nothing free for that search" : "Nothing to book right now"}</h3>
          <p className="mt-1 text-[var(--stay-muted)]">{total ? "Try other dates or fewer guests." : "Please check back soon."}</p>
          {total ? <Link href="/stay" className="stay-button mt-4">See all rentals</Link> : null}
        </div>
      )}
    </div>
  );
}
