import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, CalendarDays, CircleDollarSign, ClipboardList, FileCheck2, Home, KeyRound, Lock, Pencil, Plus, Receipt, ShieldCheck } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { NotFoundError } from "@/lib/permissions/context";
import { addDays, formatRange } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { BLOCK_REASON_LABELS, BOOKING_MODE_LABELS, bpsText, stayLengthText, timeText } from "@/lib/stays/listing";
import { getListing } from "@/server/st/listings";
import { Button } from "@/components/ui/button";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { AttentionList, Callout, DescriptionList, DetailGrid, FactGrid, LinkRows, Muted, PageBody, PageHeader, Pill, plural, Section, StatTiles, StatusBadge, toneText } from "@/components/st/ui";
import { ChargesPanel, ListingStatusActions, PriceCheck } from "@/components/st/listing-widgets";

export const metadata: Metadata = { title: "Listing" };

const baths = (half: number | null) => (half == null ? "—" : `${half / 2} bath${half === 2 ? "" : "s"}`);

// Adapted from Openfront Rental (MIT): listing detail.
export default async function ListingPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "listings.view")) return <NoAccess />;
  const { id } = await params;
  const l = await getListing(ctx, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const manage = can(ctx, "listings.manage") && l.status !== "archived";
  const pricing = can(ctx, "rates.manage") && l.status !== "archived";
  const r = l.raw;
  const missing = l.readiness.filter((c) => !c.ready);
  const editHref = `/st/listings/${l.id}/edit`;
  const nextIn = addDays(l.today, 14);
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Listings", href: "/st/listings" }, { title: l.title }]} />
      <PageHeader
        back={{ href: "/st/listings", label: "Listings" }}
        title={l.title}
        badges={<StatusBadge status={l.status} />}
        description={r.subtitle ?? undefined}
        meta={
          <>
            <span className="inline-flex items-center gap-1.5">
              <Home className="size-4 opacity-70" aria-hidden />
              {l.property.name} · {l.unit.name}
            </span>
            <span className="font-mono text-xs">/{l.slug}</span>
          </>
        }
        actions={
          <>
            {manage && (
              <Button asChild size="sm" variant="outline">
                <Link href={editHref}>
                  <Pencil aria-hidden /> Edit
                </Link>
              </Button>
            )}
            {manage && <ListingStatusActions id={l.id} status={l.status} gaps={missing.map((c) => c.label)} />}
          </>
        }
      />
      <PageBody>
        {l.status === "archived" && (
          <Callout icon={Lock} title="Archived listing">
            Its records are kept as history. It can&apos;t be edited or booked.
          </Callout>
        )}
        <StatTiles
          items={[
            { label: "Readiness", value: `${l.readiness.length - missing.length}/${l.readiness.length}`, hint: missing.length ? "checks passing" : "every check passes", tone: missing.length ? "warning" : "success", icon: ClipboardList },
            { label: "Nightly rate", value: l.nightlyCents ? formatCents(l.nightlyCents) : "Not set", hint: l.plan ? `rate plan “${l.plan.name}”` : "listing base rate", tone: l.nightlyCents ? undefined : "danger", icon: CircleDollarSign },
            { label: "Stay length", value: stayLengthText(l.minStay, l.maxStay), hint: BOOKING_MODE_LABELS[l.bookingMode], icon: KeyRound },
            { label: "Upcoming holds", value: l.holds.length, hint: "on the calendar", icon: CalendarDays },
          ]}
        />
        <DetailGrid
          main={
            <>
              <Section title="Readiness" icon={ClipboardList} flush>
                <ul className="divide-y">
                  {l.readiness.map((c) => (
                    <li key={c.id} className="flex items-start gap-3 px-4 py-2.5 text-sm">
                      <StatusBadge tone={c.ready ? "success" : "warning"} label={c.label} className="w-44 shrink-0" />
                      <span className={c.ready ? "text-muted-foreground" : toneText.warning}>{c.ready ? "Done" : c.detail}</span>
                    </li>
                  ))}
                </ul>
              </Section>

              <Section title="Booking rules" icon={KeyRound} action={manage && <Button asChild size="sm" variant="ghost"><Link href={editHref}>Edit</Link></Button>}>
                <FactGrid
                  items={[
                    { label: "Sleeps", value: l.unit.capacity ? plural(l.unit.capacity, "guest") : "—", hint: `${plural(l.unit.bedrooms ?? 0, "bedroom")} · ${baths(l.unit.bathroomsHalfUnits)}` },
                    { label: "Booking", value: BOOKING_MODE_LABELS[l.bookingMode] },
                    { label: "Stay length", value: stayLengthText(l.minStay, l.maxStay), hint: l.plan ? "from the rate plan" : "from the listing" },
                    { label: "Check-in · out", value: `${timeText(r.checkInTime)} · ${timeText(r.checkOutTime)}` },
                    { label: "Advance notice", value: plural(r.advanceNoticeHours, "hour") },
                    { label: "Booking window", value: plural(r.bookingWindowDays, "day") },
                    { label: "Security deposit", value: r.securityDepositCents ? formatCents(r.securityDepositCents) : "None" },
                    { label: "Payment", value: r.paymentLinkUrl ? `Due within ${plural(r.paymentDueHours, "hour")}${r.releaseUnpaidDays ? `; released ${plural(r.releaseUnpaidDays, "day")} later if unpaid` : ""}` : <span className={toneText.warning}>No payment link</span>, hint: r.paymentLinkUrl ? <span className="break-all">{r.paymentLinkUrl}</span> : undefined },
                    { label: "Cancellation", value: l.policy?.name ?? <span className={toneText.warning}>Not set</span> },
                  ]}
                />
              </Section>

              <Section
                title="Rate plans"
                icon={CircleDollarSign}
                count={l.ratePlans.length}
                description={l.ratePlans.length ? "The default active plan prices every stay." : "Without a plan, stays are priced from the listing's own rate."}
                action={pricing && <Button asChild size="sm" variant="ghost"><Link href={`/st/rates/new?listing=${l.id}`}><Plus aria-hidden /> New plan</Link></Button>}
                flush
              >
                <LinkRows
                  empty="No rate plans."
                  items={l.ratePlans.map((p) => ({
                    id: p.id,
                    href: `/st/rates/${p.id}`,
                    title: (
                      <span className="inline-flex items-center gap-2">
                        {p.name} {p.isDefault && <Pill tone="info">Default</Pill>} {p.status === "inactive" && <Pill>Off</Pill>}
                      </span>
                    ),
                    meta: [formatCents(p.baseNightlyCents) + " a night", p.weeklyDiscountBps ? `${bpsText(p.weeklyDiscountBps)} weekly` : null, p.monthlyDiscountBps ? `${bpsText(p.monthlyDiscountBps)} monthly` : null].filter(Boolean).join(" · "),
                  }))}
                />
              </Section>

              <Section title="Fees and taxes" icon={Receipt} flush>
                <ChargesPanel listingId={l.id} fees={l.fees} taxes={l.taxes} canManage={pricing} />
              </Section>

              {can(ctx, "calendar.view") && (
                <Section title="Upcoming holds" icon={CalendarDays} count={l.holds.length} action={<Button asChild size="sm" variant="ghost"><Link href="/st/calendar">Calendar</Link></Button>} flush>
                  <LinkRows
                    empty="Nothing on the calendar yet."
                    items={l.holds.map((h) => ({ id: h.id, title: formatRange(h.startDate, addDays(h.endDate, -1)), meta: [BLOCK_REASON_LABELS[h.reason], h.notes].filter(Boolean).join(" · ") }))}
                  />
                </Section>
              )}
            </>
          }
          aside={
            <>
              <Section title="Needs attention" icon={AlertTriangle} flush>
                <AttentionList items={missing.map((c) => ({ id: c.id, title: c.label, detail: c.detail, href: manage ? editHref : undefined, actionLabel: "Fix" }))} empty="Ready for guests." />
              </Section>
              {can(ctx, "rates.view") && (
                <Section title="Check a price" icon={CircleDollarSign} description="What a stay would cost with today's rates, fees and taxes." flush>
                  <PriceCheck listingId={l.id} defaultIn={nextIn} defaultOut={addDays(nextIn, Math.max(3, l.minStay))} />
                </Section>
              )}
              <Section title="Guest-facing copy" icon={FileCheck2} action={manage && <Button asChild size="sm" variant="ghost"><Link href={editHref}>Edit</Link></Button>}>
                {r.description ? <p className="text-sm leading-6 whitespace-pre-line text-muted-foreground">{r.description}</p> : <Muted className="text-sm">No description yet.</Muted>}
              </Section>
              <Section title="House rules" icon={ShieldCheck} count={r.houseRules.length} flush>
                {r.houseRules.length ? (
                  <ul className="divide-y text-sm">
                    {r.houseRules.map((x) => (
                      <li key={x} className="px-4 py-2">{x}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="px-4 py-4 text-sm text-muted-foreground">None yet.</p>
                )}
              </Section>
              <Section title="Amenities" count={r.amenities.length}>
                {r.amenities.length ? (
                  <ul className="flex flex-wrap gap-1.5">
                    {r.amenities.map((a) => (
                      <li key={a} className="rounded-md border px-2 py-0.5 text-xs">{a}</li>
                    ))}
                  </ul>
                ) : (
                  <Muted className="text-sm">None listed.</Muted>
                )}
              </Section>
              <Section title="Property" icon={Home} flush>
                <DescriptionList
                  items={[
                    { label: "Property", value: l.propertyAddress.name },
                    { label: "Address", value: `${l.propertyAddress.address1}, ${l.propertyAddress.city}, ${l.propertyAddress.state} ${l.propertyAddress.zip}` },
                    { label: "Unit", value: l.unit.name },
                  ]}
                />
              </Section>
            </>
          }
        />
      </PageBody>
    </>
  );
}
