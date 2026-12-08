import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { authorize, canProperty } from "@/lib/permissions/authorize";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import { db } from "@/lib/db";
import { fromDb, isISODate, toDb } from "@/lib/dates";
import type { ChecklistItem, TaskStatusValue } from "@/lib/stays/ops";
import { companyToday } from "../company";
import { ValidationError } from "../errors";
import { listParams, optText, pageSlice, reqText, timeOfDay } from "./common";

/**
 * Cleaning, turnover and other work on short-term units (D-067), adapted from Openfront Rental's
 * property tasks (MIT). Turnover cleans are made by the booking flow (stay-ops); the rest by staff.
 */

export const TASK_VIEWS = ["open", "today", "overdue", "mine", "done", "all"] as const;
type View = (typeof TASK_VIEWS)[number];
const OPEN: TaskStatusValue[] = ["open", "in_progress"];

const listSelect = {
  id: true,
  type: true,
  title: true,
  status: true,
  priority: true,
  dueOn: true,
  dueTime: true,
  checklist: true,
  assigneeId: true,
  reservationId: true,
  assignee: { select: { id: true, name: true } },
  unit: { select: { id: true, name: true } },
  property: { select: { id: true, name: true } },
} as const;

function shape<T extends { dueOn: Date; checklist: unknown; status: string }>(t: T, today: string) {
  const due = fromDb(t.dueOn);
  const list = (Array.isArray(t.checklist) ? t.checklist : []) as ChecklistItem[];
  const open = OPEN.includes(t.status as TaskStatusValue);
  return { ...t, dueOn: due, checklist: list, done: list.filter((c) => c.done).length, overdue: open && due < today, dueToday: open && due === today };
}

export async function taskTable(ctx: StaffContext, sp: Record<string, string | string[] | undefined>, propertyId?: string | null) {
  authorize(ctx, "tasks.view", { propertyId });
  const p = listParams(sp, TASK_VIEWS, "open");
  const today = await companyToday(ctx.companyId);
  const rows = (await scopedDb(ctx).propertyTask.findMany({ where: propertyId ? { propertyId } : {}, select: listSelect, orderBy: [{ dueOn: "asc" }, { dueTime: "asc" }, { createdAt: "asc" }] })).map((t) => shape(t, today));
  const isOpen = (t: (typeof rows)[number]) => OPEN.includes(t.status as TaskStatusValue);
  const inView = (t: (typeof rows)[number], v: View) =>
    v === "all" || (v === "open" ? isOpen(t) : v === "today" ? t.dueToday : v === "overdue" ? t.overdue : v === "mine" ? isOpen(t) && t.assigneeId === ctx.userId : t.status === "done");
  const q = p.q.toLowerCase();
  let matching = rows.filter((t) => inView(t, p.view) && (!q || `${t.title} ${t.unit.name} ${t.property.name} ${t.assignee?.name ?? ""}`.toLowerCase().includes(q)));
  if (p.view === "done" || p.view === "all") matching = [...matching].reverse();
  return {
    ...p,
    today,
    page: pageSlice(matching, p.page),
    matching: matching.length,
    total: rows.length,
    counts: Object.fromEntries(TASK_VIEWS.map((v) => [v, rows.filter((t) => inView(t, v)).length])) as Record<View, number>,
    stats: {
      today: rows.filter((t) => t.dueToday).length,
      overdue: rows.filter((t) => t.overdue).length,
      unassigned: rows.filter((t) => isOpen(t) && !t.assigneeId).length,
      doneThisWeek: rows.filter((t) => t.status === "done" && t.dueOn > fromDb(new Date(Date.parse(`${today}T00:00:00Z`) - 7 * 86_400_000))).length,
    },
  };
}

/** Upcoming open tasks for a list of reservations or the dashboard. */
export async function openTasks(ctx: StaffContext, where: { propertyId?: string | null; reservationId?: string; until?: string } = {}) {
  authorize(ctx, "tasks.view");
  const today = await companyToday(ctx.companyId);
  const rows = await scopedDb(ctx).propertyTask.findMany({
    where: { ...(where.propertyId ? { propertyId: where.propertyId } : {}), ...(where.reservationId ? { reservationId: where.reservationId } : { status: { in: OPEN } }), ...(where.until ? { dueOn: { lte: toDb(where.until) } } : {}) },
    select: listSelect,
    orderBy: [{ dueOn: "asc" }, { dueTime: "asc" }],
    take: 50,
  });
  return rows.map((t) => shape(t, today));
}

/** Active staff who can see this property and its tasks (assignee choices). */
export async function taskAssignees(ctx: StaffContext, propertyId: string) {
  if (!canProperty(ctx, propertyId)) throw new NotFoundError();
  const members = await db.membership.findMany({
    where: {
      companyId: ctx.companyId,
      user: { status: "active" },
      role: { isActive: true, permissions: { some: { permission: "tasks.view" } } },
      OR: [{ role: { permissions: { some: { permission: "properties.all" } } } }, { propertyAccess: { some: { propertyId } } }],
    },
    select: { user: { select: { id: true, name: true } }, role: { select: { name: true } } },
    orderBy: { user: { name: "asc" } },
  });
  return members.map((m) => ({ id: m.user.id, name: m.user.name, role: m.role.name }));
}

export async function getTask(ctx: StaffContext, id: string) {
  authorize(ctx, "tasks.view");
  const t = await scopedDb(ctx).propertyTask.findFirst({
    where: { id },
    select: {
      ...listSelect,
      notes: true,
      completionNotes: true,
      completedAt: true,
      completedById: true,
      cancelledAt: true,
      createdAt: true,
      createdById: true,
      unit: { select: { id: true, name: true, listings: { where: { status: { not: "archived" } }, select: { id: true, title: true }, take: 1 } } },
      reservation: { select: { id: true, confirmationCode: true, checkIn: true, checkOut: true, status: true } },
    },
  });
  if (!t) throw new NotFoundError();
  const today = await companyToday(ctx.companyId);
  // The next arrival on this unit, so a cleaner knows how long they have (dates only).
  const next = await db.reservation.findFirst({
    where: { unitId: t.unit.id, status: { in: ["confirmed", "pending"] }, checkIn: { gte: t.dueOn } },
    orderBy: { checkIn: "asc" },
    select: { checkIn: true },
  });
  const ids = [t.completedById, t.createdById].filter(Boolean) as string[];
  const users = ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  const name = (id: string | null) => users.find((u) => u.id === id)?.name ?? null;
  return {
    ...shape(t, today),
    today,
    nextArrival: next ? fromDb(next.checkIn) : null,
    completedBy: name(t.completedById),
    createdBy: name(t.createdById),
    reservation: t.reservation ? { ...t.reservation, checkIn: fromDb(t.reservation.checkIn), checkOut: fromDb(t.reservation.checkOut) } : null,
    assignees: await taskAssignees(ctx, t.property.id),
  };
}

/** Short-term units the user can create tasks on, with who can be assigned per property. */
export async function taskFormDeps(ctx: StaffContext) {
  authorize(ctx, "tasks.manage");
  const units = await scopedDb(ctx).unit.findMany({
    where: { kind: { in: ["short_term", "both"] }, deletedAt: null, property: { deletedAt: null } },
    select: { id: true, name: true, propertyId: true, property: { select: { name: true } } },
    orderBy: [{ property: { name: "asc" } }, { name: "asc" }],
  });
  const props = [...new Set(units.map((u) => u.propertyId))];
  const assignees = Object.fromEntries(await Promise.all(props.map(async (p) => [p, await taskAssignees(ctx, p)] as const)));
  return { units: units.map((u) => ({ id: u.id, label: `${u.property.name} · ${u.name}`, propertyId: u.propertyId })), assignees, today: await companyToday(ctx.companyId) };
}

const checklistInput = z
  .array(z.object({ label: z.string().trim().min(1).max(200), done: z.boolean().default(false) }))
  .max(50, "Keep the checklist to 50 items.")
  .default([]);

const fields = {
  title: reqText(200, "Give the task a title."),
  type: z.enum(["turnover_clean", "inspection", "maintenance", "other"], { message: "Choose a type." }),
  priority: z.enum(["low", "normal", "high"]).default("normal"),
  dueOn: z.string().refine(isISODate, "Pick a due date."),
  dueTime: z.union([z.literal(""), timeOfDay]).optional().transform((v) => v || null),
  assigneeId: z.string().max(40).optional().transform((v) => v || null),
  notes: optText(2000),
};
export const taskInput = z.object({ unitId: z.string().min(1, "Choose a unit.").max(40), ...fields, checklist: checklistInput });
export const taskEditInput = z.object(fields);

async function checkAssignee(ctx: StaffContext, propertyId: string, assigneeId: string | null) {
  if (assigneeId && !(await taskAssignees(ctx, propertyId)).some((a) => a.id === assigneeId)) throw new ValidationError("That person can't see this property's tasks.", "assigneeId");
}

export async function createTask(ctx: StaffContext, input: z.input<typeof taskInput>, ip?: string) {
  const d = taskInput.parse(input);
  const u = await scopedDb(ctx).unit.findFirst({ where: { id: d.unitId, kind: { in: ["short_term", "both"] }, deletedAt: null }, select: { id: true, propertyId: true } });
  if (!u) throw new ValidationError("Choose a short-term unit.", "unitId");
  authorize(ctx, "tasks.manage", { propertyId: u.propertyId });
  await checkAssignee(ctx, u.propertyId, d.assigneeId);
  const t = await db.propertyTask.create({
    data: { companyId: ctx.companyId, propertyId: u.propertyId, unitId: u.id, type: d.type, title: d.title, priority: d.priority, dueOn: toDb(d.dueOn)!, dueTime: d.dueTime, assigneeId: d.assigneeId, notes: d.notes, checklist: d.checklist, createdById: ctx.userId },
  });
  await audit({ action: "task.create", actorId: ctx.userId, companyId: ctx.companyId, targetType: "PropertyTask", targetId: t.id, propertyId: u.propertyId, meta: { type: d.type }, ip });
  return t.id;
}

async function editable(ctx: StaffContext, id: string) {
  const t = await scopedDb(ctx).propertyTask.findFirst({ where: { id }, select: { id: true, propertyId: true, status: true, checklist: true, title: true } });
  if (!t) throw new NotFoundError();
  authorize(ctx, "tasks.manage", { propertyId: t.propertyId });
  return t;
}

export async function updateTask(ctx: StaffContext, id: string, input: z.input<typeof taskEditInput>, ip?: string) {
  const d = taskEditInput.parse(input);
  const t = await editable(ctx, id);
  if (!OPEN.includes(t.status as TaskStatusValue)) throw new ValidationError("Reopen the task to change it.");
  await checkAssignee(ctx, t.propertyId, d.assigneeId);
  await db.propertyTask.update({ where: { id }, data: { title: d.title, type: d.type, priority: d.priority, dueOn: toDb(d.dueOn)!, dueTime: d.dueTime, assigneeId: d.assigneeId, notes: d.notes } });
  await audit({ action: "task.update", actorId: ctx.userId, companyId: ctx.companyId, targetType: "PropertyTask", targetId: id, propertyId: t.propertyId, ip });
}

export const taskOpInput = z.object({ op: z.enum(["start", "done", "cancel", "reopen", "take"]), completionNotes: optText(2000) });

export async function changeTask(ctx: StaffContext, id: string, input: z.input<typeof taskOpInput>, ip?: string) {
  const d = taskOpInput.parse(input);
  const t = await editable(ctx, id);
  const from = t.status as TaskStatusValue;
  const now = new Date();
  const rule = {
    start: { from: ["open"], data: { status: "in_progress" as const } },
    done: { from: ["open", "in_progress"], data: { status: "done" as const, completedAt: now, completedById: ctx.userId, completionNotes: d.completionNotes } },
    cancel: { from: ["open", "in_progress"], data: { status: "cancelled" as const, cancelledAt: now } },
    reopen: { from: ["done", "cancelled"], data: { status: "open" as const, completedAt: null, completedById: null, cancelledAt: null } },
    take: { from: ["open", "in_progress"], data: { assigneeId: ctx.userId } },
  }[d.op];
  if (!rule.from.includes(from)) throw new ValidationError("That can't be done to this task now. Reload the page.");
  if (d.op === "take") await checkAssignee(ctx, t.propertyId, ctx.userId);
  const moved = await db.propertyTask.updateMany({ where: { id, status: from }, data: rule.data });
  if (moved.count !== 1) throw new ValidationError("Someone else just changed this task. Reload the page.");
  await audit({ action: `task.${d.op}`, actorId: ctx.userId, companyId: ctx.companyId, targetType: "PropertyTask", targetId: id, propertyId: t.propertyId, meta: { from }, ip });
}

export const checklistOpInput = z.discriminatedUnion("op", [
  z.object({ op: z.literal("toggle"), index: z.number().int().min(0).max(49), done: z.boolean() }),
  z.object({ op: z.literal("add"), label: reqText(200, "Write the item.") }),
  z.object({ op: z.literal("remove"), index: z.number().int().min(0).max(49) }),
]);

/** Tick, add or remove a checklist item. The row is locked so two people ticking at once don't undo each other. */
export async function changeChecklist(ctx: StaffContext, id: string, input: z.input<typeof checklistOpInput>) {
  const d = checklistOpInput.parse(input);
  const t = await editable(ctx, id);
  if (!OPEN.includes(t.status as TaskStatusValue)) throw new ValidationError("Reopen the task to change its checklist.");
  await db.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<{ checklist: ChecklistItem[] }[]>`SELECT "checklist" FROM "PropertyTask" WHERE id = ${id} FOR UPDATE`;
    const list = Array.isArray(row?.checklist) ? [...row.checklist] : [];
    if (d.op === "add") {
      if (list.length >= 50) throw new ValidationError("Keep the checklist to 50 items.", "label");
      list.push({ label: d.label, done: false });
    } else {
      if (!list[d.index]) throw new ValidationError("That item is gone. Reload the page.");
      if (d.op === "toggle") list[d.index] = { ...list[d.index], done: d.done };
      else list.splice(d.index, 1);
    }
    await tx.propertyTask.update({ where: { id }, data: { checklist: list } });
  });
}
