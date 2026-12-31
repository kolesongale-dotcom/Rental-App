import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight, CircleOff, Home, Lock, Percent, Wrench } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { selectedPropertyId } from "@/lib/property-filter";
import { addDays, addMonths, formatMonthYear, formatRange } from "@/lib/dates";
import { BLOCK_REASON_LABELS } from "@/lib/stays/listing";
import { calendarMonth } from "@/server/st/calendar";
import { Button } from "@/components/ui/button";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { ScrollToToday } from "@/components/st/scroll-to-today";
import { cn } from "@/lib/utils";
import { Callout, EmptyState, LinkRows, PageBody, PageHeader, Pill, plural, Section, StatTiles, TwoColumn } from "@/components/st/ui";
import { BlockForm, HoldBar, ReleaseButton } from "@/components/st/calendar-widgets";

export const metadata: Metadata = { title: "Calendar" };

const STYLE: Record<string, { bar: string; key: string }> = {
  reservation: { bar: "bg-sky-600 text-white dark:bg-sky-500 dark:text-sky-950", key: "bg-sky-600 dark:bg-sky-500" },
  quote_hold: { bar: "bg-sky-200 text-sky-950 ring-1 ring-inset ring-sky-600/40", key: "bg-sky-200" },
  preparation: { bar: "bg-emerald-500 text-white dark:text-emerald-950", key: "bg-emerald-500" },
  maintenance: { bar: "bg-rose-500 text-white dark:text-rose-950", key: "bg-rose-500" },
  owner_block: { bar: "bg-amber-400 text-amber-950", key: "bg-amber-400" },
  // Leased nights on a unit that is also leased (D-081): striped, so it reads as "not for guests" rather than a stay.
  lease: {
    bar: "bg-violet-100 text-violet-950 ring-1 ring-inset ring-violet-500/60 bg-[repeating-linear-gradient(135deg,transparent_0_6px,rgb(139_92_246/0.18)_6px_12px)] dark:bg-violet-950 dark:text-violet-100",
    key: "bg-violet-100 ring-1 ring-inset ring-violet-500/60 bg-[repeating-linear-gradient(135deg,transparent_0_3px,rgb(139_92_246/0.35)_3px_6px)]",
  },
};
const LEGEND = ["reservation", "quote_hold", "lease", "owner_block", "preparation", "maintenance"] as const;
const LEGEND_LABEL = (r: (typeof LEGEND)[number]) => (r === "quote_hold" ? "Request" : BLOCK_REASON_LABELS[r]);

const dayIndex = (start: string, d: string) => Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000);
const lastNight = (end: string) => addDays(end, -1);

/**
 * Each day is two grid tracks, so stays can start and end mid-day: guests arrive in the
 * afternoon and leave in the morning, and the check-out night stays open.
 */
function segment(b: { startDate: string; endDate: string; reason: string }, start: string, days: number) {
  const s = dayIndex(start, b.startDate);
  const e = dayIndex(start, b.endDate);
  if (e <= 0 || s >= days || e <= s) return null;
  // Stays and leases both hand over mid-day: the last day of a lease is a guest's check-in day.
  const half = b.reason === "reservation" || b.reason === "lease" ? 1 : 0;
  const from = s < 0 ? 2 : 2 + s * 2 + half;
  const to = e >= days ? 2 + days * 2 : 2 + e * 2 + half;
  return to > from ? { from, to, nights: Math.min(e, days) - Math.max(s, 0), before: s < 0, after: e > days } : null;
}

// Adapted from Openfront Rental (MIT): host calendar.
export default async function CalendarPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "calendar.view")) return <NoAccess />;
  const sp = await searchParams;
  const propertyId = await selectedPropertyId(ctx, typeof sp.property === "string" ? sp.property : null);
  const m = await calendarMonth(ctx, typeof sp.month === "string" ? sp.month : undefined, propertyId);
  const canReservations = can(ctx, "reservations.view");
  const days = Array.from({ length: m.days }, (_, i) => addDays(m.start, i));
  const href = (month: string) => `/st/calendar?month=${month}`;
  const thisMonth = m.today.slice(0, 7);
  const label = formatMonthYear(m.start);
  const columns = `minmax(var(--unit-min), var(--unit-max)) repeat(${m.days * 2}, minmax(0.875rem, 1fr))`;
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Calendar" }]} />
      <PageHeader title="Calendar" description="Booked nights, leases, owner holds, preparation and maintenance for every unit guests can book." />
      <PageBody>
        {m.invalid && <Callout live tone="warning" title="That month isn't valid">“{m.invalid}” isn&apos;t a month (YYYY-MM). Showing {label}.</Callout>}
        <StatTiles
          items={[
            { label: "Units", value: m.stats.units, hint: `${m.stats.live} with a live listing`, icon: Home },
            { label: `Occupancy ${m.stats.year}`, value: `${m.stats.occupancy}%`, hint: `${m.stats.yearBooked.toLocaleString("en-US")} of ${m.stats.yearAvailable.toLocaleString("en-US")} available nights booked${m.stats.yearLeased ? `, ${m.stats.yearLeased.toLocaleString("en-US")} leased` : ""}`, icon: Percent },
            { label: "Holds this month", value: m.stats.holdsThisMonth, hint: "owner, preparation and maintenance", icon: Lock },
            { label: "Upcoming holds", value: m.holds.length, hint: "from today on", icon: Wrench },
          ]}
        />
        <section className="min-w-0 overflow-hidden rounded-xl border bg-card shadow-xs">
          <header className="flex flex-col gap-3 border-b px-4 py-3 md:flex-row md:items-center md:justify-between">
            <div className="flex items-center gap-2">
              <Button asChild size="icon" variant="outline" className="size-8 max-md:size-11">
                <Link href={href(addMonths(m.start, -1).slice(0, 7))} aria-label="Previous month" scroll={false}><ChevronLeft /></Link>
              </Button>
              <h2 className="min-w-36 text-center text-sm font-semibold tabular-nums">{label}</h2>
              <Button asChild size="icon" variant="outline" className="size-8 max-md:size-11">
                <Link href={href(addMonths(m.start, 1).slice(0, 7))} aria-label="Next month" scroll={false}><ChevronRight /></Link>
              </Button>
              {m.month !== thisMonth && (
                <Button asChild size="sm" variant="ghost"><Link href="/st/calendar" scroll={false}>Today</Link></Button>
              )}
            </div>
            <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Legend">
              {LEGEND.map((r) => (
                <li key={r} className="flex items-center gap-1.5"><span className={cn("h-2.5 w-4 rounded-sm", STYLE[r].key)} />{LEGEND_LABEL(r)}</li>
              ))}
            </ul>
          </header>
          {m.rows.length ? (
            <ScrollToToday month={m.month}>
              <div className="min-w-[60rem] [--unit-max:7.25rem] [--unit-min:7.25rem] md:min-w-[66rem] md:[--unit-max:13rem] md:[--unit-min:10rem]">
                <div className="grid border-b bg-muted/40" style={{ gridTemplateColumns: columns }}>
                  <div data-units className="sticky left-0 z-20 border-r bg-muted px-3 py-2 text-xs font-medium text-muted-foreground" style={{ gridColumn: 1, gridRow: 1 }}>Unit</div>
                  {days.map((d, i) => {
                    const wd = new Date(`${d}T12:00:00Z`).getUTCDay();
                    return (
                      <div key={d} data-today={d === m.today || undefined} className={cn("flex flex-col items-center border-r py-1.5 text-center leading-none last:border-r-0", (wd === 0 || wd === 6) && "bg-muted/60")} style={{ gridColumn: `${2 + i * 2} / span 2`, gridRow: 1 }}>
                        <span className="text-xs text-muted-foreground">{"SMTWTFS"[wd]}</span>
                        <span className={cn("mt-1 grid size-5 place-items-center rounded-full text-xs tabular-nums", d === m.today ? "bg-foreground font-semibold text-background" : "text-foreground/80")}>{Number(d.slice(-2))}</span>
                      </div>
                    );
                  })}
                </div>
                {m.rows.map((u) => {
                  const blocks = m.blocks.filter((b) => b.unitId === u.id);
                  const holds = blocks.filter((b) => b.reason !== "reservation" && b.reason !== "lease").length;
                  const leased = blocks.some((b) => b.reason === "lease");
                  return (
                    <div key={u.id} className="group/row grid border-b last:border-b-0" style={{ gridTemplateColumns: columns }}>
                      <div className="sticky left-0 z-20 min-w-0 border-r bg-card px-3 py-2.5 group-hover/row:bg-muted" style={{ gridColumn: 1, gridRow: 1 }}>
                        <p className="truncate text-xs font-medium">{u.listing ? <Link href={`/st/listings/${u.listing.id}`} className="hover:underline max-lg:after:absolute max-lg:after:inset-0">{u.listing.title}</Link> : u.name}</p>
                        <p className="truncate text-xs text-muted-foreground">{u.property.name} · {u.name}</p>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground tabular-nums">
                          <span className="font-medium text-foreground">{u.available > 0 ? Math.round((u.booked / u.available) * 100) : 0}%</span> booked
                          {holds ? ` · ${plural(holds, "hold")}` : ""}
                          {leased ? " · leased" : ""}
                          {!u.listing ? " · no listing" : u.listing.status !== "published" ? ` · ${u.listing.status}` : ""}
                        </p>
                      </div>
                      {days.map((d, i) => {
                        const wd = new Date(`${d}T12:00:00Z`).getUTCDay();
                        return <div key={d} aria-hidden className={cn("border-r last:border-r-0 group-hover/row:bg-muted/30", (wd === 0 || wd === 6) && "bg-muted/30", d === m.today && "bg-sky-50 dark:bg-sky-950/30")} style={{ gridColumn: `${2 + i * 2} / span 2`, gridRow: 1 }} />;
                      })}
                      {blocks.map((b) => {
                        const seg = segment(b, m.start, m.days);
                        if (!seg) return null;
                        const guest = b.reservation ? `${b.reservation.guest.firstName} ${b.reservation.guest.lastName}` : null;
                        const tenant = b.lease ? `${b.lease.primaryTenant.firstName} ${b.lease.primaryTenant.lastName}` : null;
                        const name = guest ?? (tenant ? `Lease · ${tenant}` : BLOCK_REASON_LABELS[b.reason]);
                        const dates = formatRange(b.startDate, lastNight(b.endDate));
                        const cls = cn("relative z-10 my-2 flex min-w-0 items-center overflow-hidden px-2 text-xs font-medium shadow-xs", STYLE[b.reservation?.status === "pending" ? "quote_hold" : b.reason].bar, seg.before ? "rounded-l-none" : "rounded-l-md", seg.after ? "rounded-r-none" : "rounded-r-md");
                        return (
                          <HoldBar key={b.id} id={b.id} heading={`${name} · ${u.listing?.title ?? u.name}`} dates={dates} notes={b.reservation ? `${b.reservation.status === "pending" ? "Request" : "Reservation"} ${b.reservation.confirmationCode}` : b.lease ? `Leased to a long-term tenant (${b.lease.reference}). Guests can book from the lease's last day.` : b.notes} href={b.reservationId && canReservations ? `/st/reservations/${b.reservationId}` : b.leaseId && m.canLeases ? `/lt/leases/${b.leaseId}` : undefined} linkLabel={b.leaseId ? "Open lease" : undefined} canRelease={m.canManage && b.reason !== "reservation" && b.reason !== "quote_hold" && b.reason !== "lease"} className={cls} style={{ gridColumn: `${seg.from} / ${seg.to}`, gridRow: 1 }}>
                            <span className="truncate">{name}{seg.nights > 2 ? <span className="font-normal opacity-80"> · {seg.nights}n</span> : null}</span>
                          </HoldBar>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </ScrollToToday>
          ) : (
            <EmptyState icon={CalendarDays} title="No short-term units" description="Units marked short-term in your properties appear here." />
          )}
          <footer className="border-t bg-muted/30 px-4 py-2.5 text-xs leading-5 text-muted-foreground">
            Stays run from the afternoon of check-in to the morning of check-out, so the check-out night is open. Select a hold to see its details.
          </footer>
        </section>
        <TwoColumn>
          {m.canManage ? (
            <Section title="Block nights" icon={Lock} description="Hold dates for an owner stay, preparation or maintenance.">
              {m.rows.length ? <BlockForm units={m.rows.map((u) => ({ id: u.id, label: `${u.property.name} · ${u.listing?.title ?? u.name}` }))} today={m.today} /> : <p className="text-sm text-muted-foreground">No units to block.</p>}
            </Section>
          ) : (
            <Callout title="View only">Your role can see the calendar but not hold or release nights.</Callout>
          )}
          <Section title="Upcoming holds" icon={CircleOff} count={m.holds.length} description="Owner, preparation and maintenance holds from today on." flush>
            <LinkRows
              empty="No holds coming up."
              items={m.holds.map((h) => ({
                id: h.id,
                leading: <span className={cn("block h-2.5 w-4 rounded-sm", STYLE[h.reason].key)} />,
                title: `${h.unit.property.name} · ${h.unit.name} · ${formatRange(h.startDate, lastNight(h.endDate))}`,
                meta: <span className="inline-flex flex-wrap items-center gap-1.5"><Pill>{BLOCK_REASON_LABELS[h.reason]}</Pill>{h.notes}</span>,
                trailing: m.canManage ? <ReleaseButton id={h.id} dates={formatRange(h.startDate, lastNight(h.endDate))} /> : undefined,
              }))}
            />
          </Section>
        </TwoColumn>
      </PageBody>
    </>
  );
}
