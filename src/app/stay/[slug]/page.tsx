import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { Bath, BedDouble, BedSingle, ChevronLeft, ChevronRight, Clock, House, type LucideIcon, MoveHorizontal, PawPrint, Sofa, Users } from "lucide-react";
import { formatCents } from "@/lib/money";
import { isISODate } from "@/lib/dates";
import { bpsText, timeText } from "@/lib/stays/listing";
import { PROPERTY_TYPE_LABELS } from "@/components/lt/lease-format";
import { getPublicListing } from "@/server/stay/site";
import { RulesList } from "@/components/stay/rules";
import { iconFor, type CatalogKey } from "@/components/stay/amenity-catalog";
import { PhotoSlider } from "@/components/stay/photo-slider";
import { ContactPrices } from "@/components/stay/contact-prices";
import { AvailabilityDialog } from "@/components/stay/availability-dialog";
import { UnitMap } from "@/components/stay/unit-map";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const p = await getPublicListing((await params).slug);
  return { title: p?.listing.title ?? "Not found" };
}

const BED_ICONS: Record<string, LucideIcon> = { Twin: BedSingle, "Bunk Bed": BedSingle, Daybed: BedSingle, Crib: BedSingle, "Sofa Bed": Sofa, Futon: Sofa };

function Bar({ id, children }: { id: string; children: ReactNode }) {
  return <h2 id={id} className="sr-bar mt-8 mb-3">{children}</h2>;
}

function Detail({ label, icon: Icon, value }: { label: string; icon: LucideIcon; value: ReactNode }) {
  return (
    <div className="flex flex-col items-center border-r border-[var(--stay-line-strong)] px-3 last:border-r-0 sm:px-4">
      <dt className="text-xs text-[var(--stay-ink)]">{label}</dt>
      <dd className="mt-0.5 flex items-center gap-1 text-base font-bold"><Icon className="size-4" aria-hidden />{value}</dd>
    </div>
  );
}

function IconList({ kind, items }: { kind: CatalogKey; items: string[] }) {
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-2.5 sm:grid-cols-3">
      {items.map((a) => {
        const Icon = iconFor(kind, a);
        return <li key={a} className="flex items-center gap-2 text-[0.8rem] font-semibold"><Icon className="size-5 shrink-0" aria-hidden />{a}</li>;
      })}
    </ul>
  );
}

// D-085 step 4: a unit's page, laid out like the owner's Shore Rentals listing (their request).
export default async function StayUnitPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const p = await getPublicListing((await params).slug);
  if (!p) notFound();
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === "string" && isISODate(v) && v >= p.today ? v : "");
  const initial = { checkIn: one(sp.checkIn), checkOut: one(sp.checkOut) };
  if (initial.checkOut <= initial.checkIn) initial.checkOut = "";
  const l = p.listing;
  const { deposits } = l;
  const fees = l.fees.map((f) => ({
    name: f.name,
    text: f.calc === "percentage" ? `${bpsText(f.percentBps ?? 0)} of the stay` : `${formatCents(f.amountCents ?? 0)}${f.calc === "per_night" ? " a night" : f.calc === "per_guest" ? " a guest" : ""}`,
  }));

  return (
    <div className="stay-shell pt-5">
      <nav aria-label="Other rentals" className="grid grid-cols-3 items-center">
        <div>{p.nav.total > 1 && p.nav.prev && <Link href={`/stay/${p.nav.prev}`} className="sr-info"><ChevronLeft className="size-3.5" aria-hidden />Prev</Link>}</div>
        <p className="text-center text-sm">{p.nav.index} of {p.nav.total}</p>
        <div className="text-right">{p.nav.total > 1 && p.nav.next && <Link href={`/stay/${p.nav.next}`} className="sr-info">Next<ChevronRight className="size-3.5" aria-hidden /></Link>}</div>
      </nav>

      <div className="mt-3 grid gap-x-6 gap-y-8 lg:grid-cols-[minmax(0,1fr)_18.5rem]">
        <div className="min-w-0">
          <h1 className="stay-display stay-h1">{l.title}</h1>
          <p className="mt-1 text-xs text-[var(--stay-ink)]">{l.place}{l.subtitle ? <> · <span className="font-semibold">{l.subtitle}</span></> : null}</p>
          <div className="mt-3">
            <PhotoSlider photos={l.photos} title={l.title} />
          </div>

          <Bar id="details">Details</Bar>
          <dl className="flex flex-wrap gap-y-3">
            <Detail label="Bedroom" icon={BedDouble} value={l.bedrooms === 0 ? "Studio" : l.bedrooms} />
            <Detail label="Bathroom" icon={Bath} value={l.baths} />
            <Detail label="Sleep" icon={Users} value={l.sleeps} />
            {l.squareFeet ? <Detail label="Sq. ft." icon={MoveHorizontal} value={l.squareFeet.toLocaleString("en-US")} /> : null}
            <Detail label="Type" icon={House} value={PROPERTY_TYPE_LABELS[l.type] ?? "Rental"} />
            <Detail label="Pets" icon={PawPrint} value={l.pets ? "Yes" : "No"} />
          </dl>
          {l.description && <div className="mt-4 whitespace-pre-line text-[0.9rem] leading-relaxed">{l.description}</div>}
          <AvailabilityDialog ranges={p.ranges} nightlyCents={l.nightlyCents} monthlyCents={l.monthlyCents} changeover={l.changeover} />

          {l.bedroomDetails.length > 0 && (
            <>
              <Bar id="bedrooms">Bedroom Details</Bar>
              <ul className="flex flex-wrap gap-2">
                {l.bedroomDetails.map((b, n) => (
                  <li key={n} className="relative min-w-24 border border-[#aaa] px-3 pt-4 pb-2">
                    <h3 className="absolute -top-2.5 left-1/2 -translate-x-1/2 bg-white px-2 text-xs whitespace-nowrap">{b.name || `Bedroom ${n + 1}`}</h3>
                    <ul className="flex gap-4">
                      {b.beds.map((bed, k) => {
                        const Icon = BED_ICONS[bed] ?? BedDouble;
                        return <li key={k} className="flex flex-col items-center gap-1 text-[0.7rem] text-[var(--sr-link)]"><Icon className="size-5 text-[#222]" aria-hidden />{bed}</li>;
                      })}
                    </ul>
                  </li>
                ))}
              </ul>
            </>
          )}

          <Bar id="location">Rental Location</Bar>
          <p className="text-xl text-[var(--sr-title)]">{l.address}</p>
          {l.pin ? (
            <div className="mt-3"><UnitMap lat={l.pin.lat} lng={l.pin.lng} label={l.title} /></div>
          ) : (
            <p className="mt-2 text-sm"><a className="sr-link tap" href={`https://www.openstreetmap.org/search?query=${encodeURIComponent(l.address)}`} target="_blank" rel="noreferrer">Open the map</a></p>
          )}

          <Bar id="times">Check In - Check Out Time</Bar>
          <p className="flex items-center gap-1.5 text-sm"><Clock className="size-3.5" aria-hidden />{timeText(l.checkInTime)} - <Clock className="size-3.5" aria-hidden />{timeText(l.checkOutTime)}</p>

          {(l.additionalInfo || l.houseRules.length > 0 || deposits.standard > 0 || deposits.pets || deposits.short) && (
            <>
              <Bar id="info">Additional Information</Bar>
              {l.additionalInfo && <div className="text-sm whitespace-pre-line">{l.additionalInfo}</div>}
              {(deposits.standard > 0 || deposits.pets || deposits.short) && (
                <div className="mt-4 text-sm">
                  <p>Refundable Security Deposits</p>
                  <ul className="mt-1 ml-2 space-y-1">
                    {deposits.standard > 0 && <li>{deposits.pets ? "No pets" : "Standard"} - {formatCents(deposits.standard)}</li>}
                    {deposits.pets ? <li>Pets - {formatCents(deposits.pets)}</li> : null}
                    {deposits.short ? <li>Stays under a week - {formatCents(deposits.short)}</li> : null}
                  </ul>
                </div>
              )}
              {l.houseRules.length > 0 && (
                <div className="mt-4 text-sm">
                  <h3 className="font-bold">House rules</h3>
                  <RulesList rules={l.houseRules} className="mt-1" />
                </div>
              )}
            </>
          )}

          <Bar id="fees">Fees &amp; Policy</Bar>
          <div className="space-y-2 text-sm">
            {fees.map((f) => <p key={f.name}><span className="font-bold">{f.name} :</span> {f.text}</p>)}
            <p><span className="font-bold">Cancellation Policy :</span> {l.policy ? (l.policy.summary || l.policy.name) : "Ask us."}</p>
            {l.policy?.fullTerms && <p className="whitespace-pre-line text-[var(--stay-muted)]">{l.policy.fullTerms}</p>}
          </div>

          {l.amenities.length > 0 && (<><Bar id="amenities">Amenities</Bar><IconList kind="amenities" items={l.amenities} /></>)}
          {l.features.length > 0 && (<><Bar id="features">Features</Bar><IconList kind="features" items={l.features} /></>)}
          {l.activities.length > 0 && (<><Bar id="activities">Activities</Bar><IconList kind="activities" items={l.activities} /></>)}
        </div>

        <aside className="min-w-0 lg:sticky lg:top-4 lg:self-start lg:pt-14">
          <ContactPrices slug={l.slug} today={p.today} held={p.held} sleeps={l.sleeps} petsAllowed={l.pets} changeover={l.changeover} contact={l.contact} initial={initial} />
        </aside>
      </div>

      {p.others.length > 0 && (
        <section aria-labelledby="others" className="mt-10">
          <h2 id="others" className="sr-bar">More Rentals</h2>
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {p.others.map((u) => (
              <li key={u.id} className="stay-card overflow-hidden">
                <Link href={`/stay/${u.slug}`} className="group block">
                  <div className="aspect-[4/3] bg-[var(--stay-paper-3)]">
                    {/* eslint-disable-next-line @next/next/no-img-element -- photos are resized on upload */}
                    {u.photoId && <img src={`/stay/photos/${u.photoId}`} alt="" loading="lazy" className="size-full object-cover" />}
                  </div>
                  <div className="p-3">
                    <h3 className="text-[var(--sr-title)] group-hover:underline">{u.title}</h3>
                    <p className="text-xs text-[var(--stay-muted)]">Sleeps {u.sleeps} · {u.bedrooms === 0 ? "Studio" : `${u.bedrooms} bed`} · {u.baths} bath · Pets {u.pets ? "Yes" : "No"}</p>
                    {u.fromCents !== null && <p className="mt-1 text-sm">from <span className="font-semibold">{formatCents(u.fromCents)}</span> / night</p>}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
