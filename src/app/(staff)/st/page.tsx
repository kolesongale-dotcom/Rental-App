import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle, ArrowRight, CalendarClock, ListChecks, LogIn, LogOut, Wallet } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { selectedPropertyId } from "@/lib/property-filter";
import { formatISODate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { timeText } from "@/lib/stays/listing";
import { TASK_STATUS_LABELS } from "@/lib/stays/ops";
import { stToday, type StToday } from "@/server/st/dashboard";
import { Button } from "@/components/ui/button";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { TASK_TONE } from "@/components/st/ops-tones";
import { AttentionList, LinkRows, PageBody, PageHeader, Section, StatTiles, StatusBadge, TwoColumn, plural } from "@/components/st/ui";

export const metadata: Metadata = { title: "Today" };

type Stay = StToday["arrivals"][number];
const stayRow = (s: Stay, meta: string) => ({ id: s.id, href: `/st/reservations/${s.id}`, title: s.guest, meta: `${s.listing} · ${meta}` });

// Adapted from Openfront Rental (MIT): the operator's day at a glance.
export default async function StTodayPage({ searchParams }: { searchParams: Promise<{ property?: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "reservations.view")) {
    // A cleaner's day is their task list.
    if (can(ctx, "tasks.view")) redirect("/st/tasks?view=today");
    return <NoAccess />;
  }
  const propertyId = await selectedPropertyId(ctx, (await searchParams).property);
  const d = await stToday(ctx, propertyId);
  const overdueTasks = d.tasks?.filter((t) => t.overdue).length ?? 0;
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Today" }]} />
      <PageHeader
        title="Today"
        description={formatISODate(d.today)}
        actions={
          d.requests > 0 ? (
            <Button asChild size="sm" variant="outline">
              <Link href="/st/reservations?view=requests">{plural(d.requests, "request")} to answer <ArrowRight aria-hidden /></Link>
            </Button>
          ) : null
        }
      />
      <PageBody>
        <StatTiles
          items={[
            { label: "Arrivals", value: d.arrivals.length, hint: "checking in today", icon: LogIn },
            { label: "Departures", value: d.departures.length, hint: "checking out today", icon: LogOut },
            { label: "In house", value: d.inHouse.length, hint: "checked in now", icon: CalendarClock, href: "/st/reservations?view=in_stay" },
            ...(d.tasks ? [{ label: "Tasks due", value: d.tasks.length, hint: overdueTasks ? `${overdueTasks} overdue` : "by today", tone: overdueTasks ? ("danger" as const) : undefined, icon: ListChecks, href: "/st/tasks?view=today" }] : []),
            ...(d.owed ? [{ label: "Owed", value: formatCents(d.owed.cents), hint: d.owed.overdue ? `${plural(d.owed.overdue, "stay")} past due` : plural(d.owed.count, "stay"), tone: d.owed.overdue ? ("danger" as const) : undefined, icon: Wallet }] : []),
          ]}
        />

        <TwoColumn>
          <Section title="Arriving today" icon={LogIn} count={d.arrivals.length} flush>
            <LinkRows empty="No arrivals today." items={d.arrivals.map((s) => stayRow(s, `from ${timeText(s.checkInTime)} · ${plural(s.guests, "guest")}${s.agreement === "pending" ? " · agreement not signed" : ""}`))} />
          </Section>
          <Section title="Leaving today" icon={LogOut} count={d.departures.length} flush>
            <LinkRows empty="No departures today." items={d.departures.map((s) => stayRow(s, `by ${timeText(s.checkOutTime)}${s.balanceCents > 0 ? ` · ${formatCents(s.balanceCents)} owed` : ""}`))} />
          </Section>
        </TwoColumn>

        <TwoColumn>
          <Section title="Needs attention" icon={AlertTriangle} count={d.attentionCount} flush action={d.attentionCount > d.attention.length ? <Button asChild size="sm" variant="ghost"><Link href="/st/reservations?view=attention">See all</Link></Button> : null}>
            <AttentionList
              empty="Nothing needs attention."
              items={d.attention.map((s) => ({ id: s.id, title: `${s.guest} · ${s.listing}`, detail: s.attention.join(" · "), href: `/st/reservations/${s.id}`, actionLabel: "Open" }))}
            />
          </Section>
          {d.tasks ? (
            <Section title="Tasks due" icon={ListChecks} count={d.tasks.length} flush action={<Button asChild size="sm" variant="ghost"><Link href="/st/tasks">All tasks</Link></Button>}>
              <LinkRows
                empty="Nothing due today."
                items={d.tasks.slice(0, 8).map((t) => ({
                  id: t.id,
                  href: `/st/tasks/${t.id}`,
                  title: t.title,
                  meta: (
                    <span className="inline-flex flex-wrap items-center gap-2">
                      <StatusBadge tone={t.overdue ? "danger" : TASK_TONE[t.status]} label={t.overdue ? "Overdue" : TASK_STATUS_LABELS[t.status]} />
                      <span>{t.unit.name}{t.dueTime ? ` · by ${timeText(t.dueTime)}` : ""}</span>
                      <span>{t.assignee?.name ?? "Not assigned"}</span>
                    </span>
                  ),
                }))}
              />
            </Section>
          ) : (
            <Section title="In house" icon={CalendarClock} count={d.inHouse.length} flush>
              <LinkRows empty="No one is checked in." items={d.inHouse.map((s) => stayRow(s, `leaves ${formatISODate(s.checkOut)}`))} />
            </Section>
          )}
        </TwoColumn>

        <Section title="Next 7 days" icon={CalendarClock} count={d.upcoming.length} flush>
          <LinkRows empty="No arrivals in the next 7 days." items={d.upcoming.map((s) => stayRow(s, `${formatISODate(s.checkIn)} · ${plural(s.nights, "night")}`))} />
        </Section>
      </PageBody>
    </>
  );
}
