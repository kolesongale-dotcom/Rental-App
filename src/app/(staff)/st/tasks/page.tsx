import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, CalendarClock, CircleCheck, ListChecks, Plus, UserX } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { selectedPropertyId } from "@/lib/property-filter";
import { formatISODate } from "@/lib/dates";
import { timeText } from "@/lib/stays/listing";
import { TASK_PRIORITY_LABELS, TASK_STATUS_LABELS, TASK_TYPE_LABELS } from "@/lib/stays/ops";
import { taskTable } from "@/server/st/tasks";
import { Button } from "@/components/ui/button";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { DataTable, ListSection, listHref, type Column } from "@/components/st/list";
import { TASK_TONE } from "@/components/st/ops-tones";
import { EmptyState, Muted, PageBody, PageHeader, RowLink, StatTiles, StatusBadge, SubLine, toneText } from "@/components/st/ui";

export const metadata: Metadata = { title: "Tasks" };
const BASE = "/st/tasks";
type Row = Awaited<ReturnType<typeof taskTable>>["page"]["rows"][number];

// Adapted from Openfront Rental (MIT): property tasks.
export default async function TasksPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "tasks.view")) return <NoAccess />;
  const sp = await searchParams;
  const propertyId = await selectedPropertyId(ctx, typeof sp.property === "string" ? sp.property : null);
  const t = await taskTable(ctx, sp, propertyId);
  const due = (r: Row) => (r.dueToday ? "Today" : formatISODate(r.dueOn)) + (r.dueTime ? `, by ${timeText(r.dueTime)}` : "");
  const columns: Column<Row>[] = [
    {
      id: "task",
      header: "Task",
      cell: (r) => (
        <div className="max-w-sm min-w-0">
          <RowLink href={`${BASE}/${r.id}`} className="block truncate">{r.title}</RowLink>
          <SubLine>{TASK_TYPE_LABELS[r.type]} · {r.property.name} · {r.unit.name}{r.priority === "high" ? " · High priority" : ""}</SubLine>
          <SubLine mobileOnly="md" className={r.overdue ? toneText.danger : undefined}>Due {due(r)}</SubLine>
        </div>
      ),
    },
    { id: "status", header: "Status", cell: (r) => <div><StatusBadge tone={TASK_TONE[r.status]} label={TASK_STATUS_LABELS[r.status]} />{r.checklist.length > 0 && <SubLine>{r.done}/{r.checklist.length} steps</SubLine>}</div> },
    { id: "due", header: "Due", hideBelow: "md", cell: (r) => <span className={r.overdue ? toneText.danger : undefined}>{due(r)}{r.overdue && <SubLine className={toneText.danger}>Overdue</SubLine>}</span> },
    { id: "assignee", header: "Assigned to", hideBelow: "lg", cell: (r) => (r.assignee ? r.assignee.name : <Muted>Not assigned</Muted>) },
    { id: "priority", header: "Priority", hideBelow: "xl", cell: (r) => <Muted>{TASK_PRIORITY_LABELS[r.priority]}</Muted> },
  ];
  const newButton = can(ctx, "tasks.manage") ? (
    <Button asChild size="sm"><Link href={`${BASE}/new`}><Plus aria-hidden /> New task</Link></Button>
  ) : null;
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Tasks" }]} />
      <PageHeader title="Tasks" description="Cleaning, turnovers and other work on your short-term units. A turnover clean is added for every confirmed stay." actions={newButton} />
      <PageBody>
        <StatTiles
          items={[
            { label: "Due today", value: t.stats.today, hint: "open tasks", icon: CalendarClock, href: listHref(BASE, { view: "today" }), active: t.view === "today" },
            { label: "Overdue", value: t.stats.overdue, hint: "past their due date", tone: t.stats.overdue ? "danger" : "success", icon: AlertTriangle, href: listHref(BASE, { view: "overdue" }), active: t.view === "overdue" },
            { label: "Not assigned", value: t.stats.unassigned, hint: "open tasks", tone: t.stats.unassigned ? "warning" : undefined, icon: UserX },
            { label: "Done", value: t.stats.doneThisWeek, hint: "in the last 7 days", icon: CircleCheck, href: listHref(BASE, { view: "done" }), active: t.view === "done" },
          ]}
        />
        <ListSection
          base={BASE}
          view={t.view}
          q={t.q}
          placeholder="Search task, unit or person"
          noun={{ one: "task", many: "tasks" }}
          total={t.total}
          visible={t.matching}
          page={t.page}
          tabs={[
            { id: "open", label: "Open", count: t.counts.open },
            { id: "today", label: "Today", count: t.counts.today },
            { id: "overdue", label: "Overdue", count: t.counts.overdue, tone: "warning" },
            { id: "mine", label: "Mine", count: t.counts.mine },
            { id: "done", label: "Done", count: t.counts.done },
            { id: "all", label: "All", count: t.counts.all },
          ]}
          empty={<EmptyState icon={ListChecks} title="No tasks here" description="Turnover cleans appear when stays are confirmed. Add other work with New task." action={newButton} />}
        >
          <DataTable rows={t.page.rows} columns={columns} getKey={(r) => r.id} caption="Tasks" />
        </ListSection>
      </PageBody>
    </>
  );
}
