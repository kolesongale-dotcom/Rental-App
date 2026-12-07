import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ClipboardList, Info, ListChecks } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { NotFoundError } from "@/lib/permissions/context";
import { formatISODate, formatRange } from "@/lib/dates";
import { timeText } from "@/lib/stays/listing";
import { TASK_PRIORITY_LABELS, TASK_STATUS_LABELS, TASK_TYPE_LABELS } from "@/lib/stays/ops";
import { getTask } from "@/server/st/tasks";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { TASK_TONE } from "@/components/st/ops-tones";
import { Checklist, EditTask, TaskActions } from "@/components/st/ops-widgets";
import { Callout, DescriptionList, DetailGrid, PageBody, PageHeader, Section, StatusBadge, toneText } from "@/components/st/ui";

export const metadata: Metadata = { title: "Task" };
const when = (d: Date | null) => (d ? new Date(d).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "—");

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "tasks.view")) return <NoAccess />;
  const { id } = await params;
  const t = await getTask(ctx, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const manage = can(ctx, "tasks.manage");
  const open = t.status === "open" || t.status === "in_progress";
  const listing = t.unit.listings[0];
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Tasks", href: "/st/tasks" }, { title: TASK_TYPE_LABELS[t.type] }]} />
      <PageHeader
        back={{ href: "/st/tasks", label: "Tasks" }}
        title={t.title}
        badges={<StatusBadge tone={TASK_TONE[t.status]} label={TASK_STATUS_LABELS[t.status]} />}
        meta={
          <>
            <span>{t.property.name} · {t.unit.name}</span>
            <span className={t.overdue ? toneText.danger : undefined}>Due {formatISODate(t.dueOn)}{t.dueTime ? ` by ${timeText(t.dueTime)}` : ""}{t.overdue ? " (overdue)" : ""}</span>
          </>
        }
        actions={manage && <><TaskActions id={t.id} status={t.status} mine={t.assigneeId === ctx.userId} canTake={t.assignees.some((a) => a.id === ctx.userId)} />{open && <EditTask task={t} assignees={t.assignees} />}</>}
      />
      <PageBody>
        {t.status === "done" && t.completionNotes && <Callout tone="success" title={`Done ${when(t.completedAt)}${t.completedBy ? ` by ${t.completedBy}` : ""}`}>{t.completionNotes}</Callout>}
        <DetailGrid
          main={
            <>
              <Section title="Checklist" icon={ListChecks} count={t.checklist.length} flush>
                <Checklist id={t.id} items={t.checklist} editable={manage && open} />
              </Section>
              {t.notes && (
                <Section title="Notes" icon={Info}>
                  <p className="text-sm whitespace-pre-line">{t.notes}</p>
                </Section>
              )}
            </>
          }
          aside={
            <Section title="Details" icon={ClipboardList} flush>
              <DescriptionList
                items={[
                  { label: "Type", value: TASK_TYPE_LABELS[t.type] },
                  { label: "Priority", value: TASK_PRIORITY_LABELS[t.priority] },
                  { label: "Assigned to", value: t.assignee?.name ?? "Not assigned" },
                  { label: "Unit", value: listing && can(ctx, "listings.view") ? <Link className="hover:underline" href={`/st/listings/${listing.id}`}>{listing.title}</Link> : t.unit.name },
                  ...(t.reservation
                    ? [{ label: "Stay", value: can(ctx, "reservations.view") ? <Link className="hover:underline" href={`/st/reservations/${t.reservation.id}`}>{formatRange(t.reservation.checkIn, t.reservation.checkOut)}</Link> : formatRange(t.reservation.checkIn, t.reservation.checkOut) }]
                    : []),
                  { label: "Next arrival", value: t.nextArrival ? formatISODate(t.nextArrival) : "None booked" },
                  { label: "Created", value: `${when(t.createdAt)}${t.createdBy ? ` by ${t.createdBy}` : t.reservation ? " for the stay" : ""}` },
                  ...(t.status === "done" ? [{ label: "Done", value: `${when(t.completedAt)}${t.completedBy ? ` by ${t.completedBy}` : ""}` }] : []),
                ]}
              />
            </Section>
          }
        />
      </PageBody>
    </>
  );
}
