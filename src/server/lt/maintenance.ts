import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { authorize, can, canProperty } from "@/lib/permissions/authorize";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import { db } from "@/lib/db";
import { startOfMonth, toDb } from "@/lib/dates";
import { parseDollars } from "@/lib/money";
import type { MaintenancePriority, MaintenanceStatus, Prisma } from "@/generated/prisma/client";
import { companyToday, nextNumber } from "../company";
import { ValidationError } from "../errors";
import { paginate, tableParams } from "../table";
import { fullName } from "./tenants";
import { notifyTenants } from "../notify-staff";

/**
 * Maintenance tickets (adapted from OpenKOS MaintenanceTicketController,
 * BlockUnit and ResolveTicket, Apache-2.0). A ticket can block its unit:
 * the unit shows Maintenance until the last blocking ticket on it is
 * resolved, cancelled or deleted, then goes back to Occupied or Available.
 */

type Tx = Prisma.TransactionClient;
const plain = (tx: unknown) => tx as Tx;

export const PRIORITIES = ["low", "medium", "high", "urgent"] as const satisfies readonly MaintenancePriority[];
export const TICKET_STATUSES = ["reported", "in_progress", "resolved", "cancelled"] as const satisfies readonly MaintenanceStatus[];
const OPEN: MaintenanceStatus[] = ["reported", "in_progress"];

/** OpenKOS TransitionValidator: Reported → In progress | Cancelled; In progress → Resolved | Cancelled. */
export const TRANSITIONS: Record<MaintenanceStatus, MaintenanceStatus[]> = {
  reported: ["in_progress", "cancelled"],
  in_progress: ["resolved", "cancelled"],
  resolved: [],
  cancelled: [],
};

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || null);

const optMoney = z
  .string()
  .optional()
  .transform((v, c) => {
    if (!v?.trim()) return null;
    const cents = parseDollars(v);
    if (cents === null || cents < 0) {
      c.addIssue({ code: "custom", message: "Enter an amount like 125.00." });
      return z.NEVER;
    }
    return cents;
  });

/** Put a unit back to Occupied/Available once no open blocking ticket is left on it. */
async function releaseUnit(tx: Tx, unitId: string, exceptTicketId: string) {
  await tx.$queryRaw`SELECT "id" FROM "Unit" WHERE "id" = ${unitId} FOR UPDATE`;
  const stillBlocked = await tx.maintenanceTicket.count({
    where: { unitId, id: { not: exceptTicketId }, blocksUnit: true, status: { in: OPEN }, deletedAt: null },
  });
  if (stillBlocked) return null;
  const unit = await tx.unit.findUniqueOrThrow({ where: { id: unitId }, select: { status: true, name: true } });
  if (unit.status !== "maintenance") return null;
  const leased = await tx.lease.count({ where: { unitId, status: "active" } });
  const status = leased ? "occupied" : "available";
  await tx.unit.update({ where: { id: unitId }, data: { status } });
  return { name: unit.name, status };
}

// ───────────────────────── Create / edit ─────────────────────────

export const ticketInput = z
  .object({
    propertyId: z.string().min(1, "Choose a property.").max(40),
    unitId: z
      .string()
      .max(40)
      .optional()
      .transform((v) => v || null),
    title: z.string().trim().min(1, "Enter a short title.").max(120),
    description: optText(4000),
    priority: z.enum(PRIORITIES).default("medium"),
    blocksUnit: z.boolean().default(false),
  })
  .strict();

export async function createTicket(ctx: StaffContext, input: z.input<typeof ticketInput>, ip?: string, opts: { tenantId?: string } = {}) {
  const d = ticketInput.parse(input);
  if (!canProperty(ctx, d.propertyId)) throw new NotFoundError();
  authorize(ctx, "maintenance.create", { propertyId: d.propertyId });
  const sdb = scopedDb(ctx);
  const property = await sdb.property.findFirst({ where: { id: d.propertyId, deletedAt: null }, select: { id: true } });
  if (!property) throw new ValidationError("Choose a property.", "propertyId");
  if (d.blocksUnit && !d.unitId) throw new ValidationError("Choose the unit to block, or untick Block unit.", "unitId");
  const today = await companyToday(ctx.companyId);
  const result = await sdb.$transaction(async (stx) => {
    const tx = plain(stx);
    let leaseId: string | null = null;
    if (d.unitId) {
      await tx.$queryRaw`SELECT "id" FROM "Unit" WHERE "id" = ${d.unitId} FOR UPDATE`;
      const unit = await stx.unit.findFirst({
        where: { id: d.unitId, propertyId: d.propertyId, deletedAt: null, kind: { in: ["long_term", "both"] } },
        select: { id: true, status: true, leases: { where: { status: "active" }, select: { id: true } } },
      });
      if (!unit) throw new ValidationError("Choose a unit of this property.", "unitId");
      leaseId = unit.leases[0]?.id ?? null;
      if (d.blocksUnit && unit.status !== "maintenance") await stx.unit.update({ where: { id: unit.id }, data: { status: "maintenance" } });
    }
    const reference = await nextNumber(tx, ctx.companyId, "ticket", Number(today.slice(0, 4)));
    return stx.maintenanceTicket.create({
      data: {
        companyId: ctx.companyId,
        propertyId: d.propertyId,
        unitId: d.unitId,
        leaseId,
        reference,
        title: d.title,
        description: d.description,
        priority: d.priority,
        blocksUnit: d.blocksUnit && !!d.unitId,
        createdById: opts.tenantId ? null : ctx.userId,
        reportedByTenantId: opts.tenantId ?? null,
      },
      select: { id: true, reference: true },
    });
  });
  await audit({
    action: "maintenance.create",
    actorId: ctx.userId || null,
    companyId: ctx.companyId,
    targetType: "maintenance_ticket",
    targetId: result.id,
    propertyId: d.propertyId,
    meta: { reference: result.reference, priority: d.priority, blocksUnit: d.blocksUnit },
    ip,
  });
  return result;
}

export const ticketEditInput = z
  .object({
    title: z.string().trim().min(1, "Enter a short title.").max(120),
    description: optText(4000),
    priority: z.enum(PRIORITIES),
    cost: optMoney,
  })
  .strict();

export async function updateTicket(ctx: StaffContext, id: string, input: z.input<typeof ticketEditInput>, ip?: string) {
  const d = ticketEditInput.parse(input);
  const sdb = scopedDb(ctx);
  const t = await sdb.maintenanceTicket.findFirst({ where: { id, deletedAt: null }, select: { propertyId: true, reference: true } });
  if (!t) throw new NotFoundError();
  authorize(ctx, "maintenance.update", { propertyId: t.propertyId });
  await sdb.maintenanceTicket.update({
    where: { id },
    data: { title: d.title, description: d.description, priority: d.priority, costCents: d.cost },
  });
  await audit({ action: "maintenance.update", actorId: ctx.userId, companyId: ctx.companyId, targetType: "maintenance_ticket", targetId: id, propertyId: t.propertyId, meta: { reference: t.reference }, ip });
}

// ───────────────────────── Status ─────────────────────────

export const statusInput = z
  .object({
    status: z.enum(TICKET_STATUSES),
    resolutionNotes: optText(4000),
    cost: optMoney,
    /** Leave the unit under Maintenance after closing (e.g. more work coming). */
    keepUnitBlocked: z.boolean().default(false),
  })
  .strict();

export async function changeTicketStatus(ctx: StaffContext, id: string, input: z.input<typeof statusInput>, ip?: string) {
  const d = statusInput.parse(input);
  const sdb = scopedDb(ctx);
  const t = await sdb.maintenanceTicket.findFirst({ where: { id, deletedAt: null }, select: { propertyId: true, reference: true, title: true, reportedByTenantId: true } });
  if (!t) throw new NotFoundError();
  authorize(ctx, "maintenance.update", { propertyId: t.propertyId });
  const released = await sdb.$transaction(async (stx) => {
    const tx = plain(stx);
    const [cur] = await tx.$queryRaw<{ status: MaintenanceStatus; unitId: string | null; blocksUnit: boolean }[]>`
      SELECT "status", "unitId", "blocksUnit" FROM "MaintenanceTicket" WHERE "id" = ${id} FOR UPDATE`;
    if (!TRANSITIONS[cur.status].includes(d.status)) {
      const label = (s: string) => s.replace("_", " ");
      throw new ValidationError(`A ${label(cur.status)} ticket can't be marked ${label(d.status)}.`);
    }
    const now = new Date();
    await stx.maintenanceTicket.update({
      where: { id },
      data: {
        status: d.status,
        ...(d.status === "in_progress" && { startedAt: now }),
        ...(d.status === "resolved" && { resolvedAt: now, resolutionNotes: d.resolutionNotes, ...(d.cost !== null && { costCents: d.cost }) }),
        ...(d.status === "cancelled" && { cancelledAt: now, ...(d.resolutionNotes && { resolutionNotes: d.resolutionNotes }) }),
      },
    });
    const closing = d.status === "resolved" || d.status === "cancelled";
    return closing && cur.blocksUnit && cur.unitId && !d.keepUnitBlocked ? releaseUnit(tx, cur.unitId, id) : null;
  });
  await audit({
    action: `maintenance.${d.status}`,
    actorId: ctx.userId,
    companyId: ctx.companyId,
    targetType: "maintenance_ticket",
    targetId: id,
    propertyId: t.propertyId,
    meta: { reference: t.reference, unitReleased: released?.status ?? null },
    ip,
  });
  // D-084: the tenant who asked hears how it's going.
  if (t.reportedByTenantId && d.status !== "reported") {
    const copy = {
      in_progress: { subject: `Repair started: ${t.title}`, lines: [`Work has started on your repair request "${t.title}" (${t.reference}).`] },
      resolved: { subject: `Repair done: ${t.title}`, lines: [`Your repair request "${t.title}" (${t.reference}) is marked done.`, ...(d.resolutionNotes ? [`Notes: ${d.resolutionNotes}`] : []), "If something still isn't right, please send a new request."] },
      cancelled: { subject: `Repair request closed: ${t.title}`, lines: [`Your repair request "${t.title}" (${t.reference}) was closed without a repair.`, ...(d.resolutionNotes ? [`Notes: ${d.resolutionNotes}`] : []), "Please get in touch if you have questions."] },
    }[d.status];
    await notifyTenants({ companyId: ctx.companyId, propertyId: t.propertyId, tenantIds: [t.reportedByTenantId], kind: "repair_update", ...copy, path: "/portal/maintenance", action: "See your requests", dedupeKey: `repair_update:${id}:${d.status}` });
  }
  return { unitReleased: released };
}

// ───────────────────────── Assign / delete ─────────────────────────

/** Active staff who can see this property (assignee choices). */
export async function assignableStaff(ctx: StaffContext, propertyId: string) {
  if (!canProperty(ctx, propertyId)) throw new NotFoundError();
  const members = await db.membership.findMany({
    where: {
      companyId: ctx.companyId,
      user: { status: "active" },
      role: { isActive: true, permissions: { some: { permission: "maintenance.view" } } },
      OR: [{ role: { permissions: { some: { permission: "properties.all" } } } }, { propertyAccess: { some: { propertyId } } }],
    },
    select: { user: { select: { id: true, name: true } }, role: { select: { name: true } } },
    orderBy: { user: { name: "asc" } },
  });
  return members.map((m) => ({ id: m.user.id, name: m.user.name, role: m.role.name }));
}

export const assignInput = z.object({ assigneeId: z.string().max(40).nullable() }).strict();

export async function assignTicket(ctx: StaffContext, id: string, input: z.input<typeof assignInput>, ip?: string) {
  const d = assignInput.parse(input);
  const sdb = scopedDb(ctx);
  const t = await sdb.maintenanceTicket.findFirst({ where: { id, deletedAt: null }, select: { propertyId: true, reference: true, status: true } });
  if (!t) throw new NotFoundError();
  // Taking a ticket yourself needs Update; assigning someone else (or clearing) needs Assign (OpenKOS).
  authorize(ctx, d.assigneeId === ctx.userId ? "maintenance.update" : "maintenance.assign", { propertyId: t.propertyId });
  if (!OPEN.includes(t.status)) throw new ValidationError("Closed tickets can't be reassigned.");
  if (d.assigneeId && !(await assignableStaff(ctx, t.propertyId)).some((s) => s.id === d.assigneeId)) {
    throw new ValidationError("Choose someone who works on this property.", "assigneeId");
  }
  await sdb.maintenanceTicket.update({ where: { id }, data: { assigneeId: d.assigneeId } });
  await audit({ action: "maintenance.assign", actorId: ctx.userId, companyId: ctx.companyId, targetType: "maintenance_ticket", targetId: id, propertyId: t.propertyId, meta: { reference: t.reference, assigneeId: d.assigneeId }, ip });
}

/** Remove a ticket from lists (kept for the audit trail). Frees its unit like a cancel. */
export async function deleteTicket(ctx: StaffContext, id: string, ip?: string) {
  const sdb = scopedDb(ctx);
  const t = await sdb.maintenanceTicket.findFirst({ where: { id, deletedAt: null }, select: { propertyId: true, reference: true, status: true, unitId: true, blocksUnit: true } });
  if (!t) throw new NotFoundError();
  authorize(ctx, "maintenance.delete", { propertyId: t.propertyId });
  await sdb.$transaction(async (stx) => {
    await stx.maintenanceTicket.update({ where: { id }, data: { deletedAt: new Date() } });
    if (t.blocksUnit && t.unitId && OPEN.includes(t.status)) await releaseUnit(plain(stx), t.unitId, id);
  });
  await audit({ action: "maintenance.delete", actorId: ctx.userId, companyId: ctx.companyId, targetType: "maintenance_ticket", targetId: id, propertyId: t.propertyId, meta: { reference: t.reference }, ip });
}

// ───────────────────────── Lists ─────────────────────────

export const ticketListParams = tableParams(["reference", "title", "priority", "status", "created"] as const, "-created");

const listInclude = {
  property: { select: { id: true, name: true } },
  unit: { select: { id: true, name: true } },
  reportedByTenant: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.MaintenanceTicketInclude;

type TicketWithList = Prisma.MaintenanceTicketGetPayload<{ include: typeof listInclude }>;

const PRIORITY_RANK: Record<MaintenancePriority, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

async function staffNames(companyId: string, ids: (string | null)[]) {
  const uniq = [...new Set(ids.filter((x): x is string => !!x))];
  if (!uniq.length) return new Map<string, string>();
  const users = await db.user.findMany({ where: { id: { in: uniq }, memberships: { some: { companyId } } }, select: { id: true, name: true } });
  return new Map(users.map((u) => [u.id, u.name]));
}

function toTicketRow(t: TicketWithList, names: Map<string, string>) {
  return {
    id: t.id,
    reference: t.reference,
    title: t.title,
    priority: t.priority,
    status: t.status,
    blocksUnit: t.blocksUnit,
    property: t.property,
    unit: t.unit,
    leaseId: t.leaseId,
    assignee: t.assigneeId ? { id: t.assigneeId, name: names.get(t.assigneeId) ?? "Former staff" } : null,
    reportedBy: t.reportedByTenant ? `${fullName(t.reportedByTenant)} (tenant)` : t.createdById ? (names.get(t.createdById) ?? null) : null,
    costCents: t.costCents,
    createdAt: t.createdAt.toISOString(),
    resolvedAt: t.resolvedAt?.toISOString() ?? null,
  };
}

export type TicketRow = ReturnType<typeof toTicketRow>;

const csv = (v: string | undefined) => (v ? v.split(",").filter(Boolean) : []);

export async function ticketTable(ctx: StaffContext, raw: Record<string, string>, scope: { propertyId?: string; unitId?: string; leaseId?: string } = {}) {
  authorize(ctx, "maintenance.view");
  const p = ticketListParams.parse(raw);
  const statuses = csv(raw.status).filter((s): s is MaintenanceStatus => (TICKET_STATUSES as readonly string[]).includes(s));
  const priorities = csv(raw.priority).filter((s): s is MaintenancePriority => (PRIORITIES as readonly string[]).includes(s));
  const propertyIds = csv(raw.properties).filter((id) => canProperty(ctx, id));
  const base: Prisma.MaintenanceTicketWhereInput[] = [{ deletedAt: null }];
  if (scope.propertyId) base.push({ propertyId: scope.propertyId });
  if (scope.unitId) base.push({ unitId: scope.unitId });
  if (scope.leaseId) base.push({ leaseId: scope.leaseId });
  const and = [...base];
  if (statuses.length) and.push({ status: { in: statuses } });
  if (priorities.length) and.push({ priority: { in: priorities } });
  if (propertyIds.length) and.push({ propertyId: { in: propertyIds } });
  const assigned = csv(raw.assigned);
  const who: Prisma.MaintenanceTicketWhereInput[] = [];
  if (assigned.includes("me")) who.push({ assigneeId: ctx.userId });
  if (assigned.includes("none")) who.push({ assigneeId: null });
  if (who.length) and.push({ OR: who });
  if (p.search) {
    const s = { contains: p.search, mode: "insensitive" as const };
    and.push({ OR: [{ reference: s }, { title: s }, { description: s }, { unit: { name: s } }, { property: { name: s } }] });
  }
  const where: Prisma.MaintenanceTicketWhereInput = { AND: and };
  const dir = p.sort.desc ? "desc" : "asc";
  const sdb = scopedDb(ctx);
  const today = await companyToday(ctx.companyId);
  const counts = (extra: Prisma.MaintenanceTicketWhereInput) => sdb.maintenanceTicket.count({ where: { AND: [...base, extra] } });
  // Priority sorts by urgency, not alphabetically, so it is ordered in memory over the filtered set.
  const byPriority = p.sort.col === "priority";
  const orderBy = {
    reference: [{ reference: dir }],
    title: [{ title: dir }],
    priority: [{ createdAt: "desc" }],
    status: [{ status: dir }, { createdAt: "desc" }],
    created: [{ createdAt: dir }],
  }[p.sort.col] as Prisma.MaintenanceTicketOrderByWithRelationInput[];
  const [total, rows, open, urgent, inProgress, resolvedMonth] = await Promise.all([
    sdb.maintenanceTicket.count({ where }),
    sdb.maintenanceTicket.findMany({
      where,
      orderBy,
      include: listInclude,
      ...(byPriority ? { take: 1000 } : { skip: (p.page - 1) * p.per_page, take: p.per_page }),
    }),
    counts({ status: { in: OPEN } }),
    counts({ status: { in: OPEN }, priority: { in: ["urgent", "high"] } }),
    counts({ status: "in_progress" }),
    counts({ status: "resolved", resolvedAt: { gte: toDb(startOfMonth(today)) } }),
  ]);
  let list = rows;
  if (byPriority) {
    list = [...rows].sort((a, b) => (PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]) * (p.sort.desc ? -1 : 1));
    list = list.slice((p.page - 1) * p.per_page, p.page * p.per_page);
  }
  const names = await staffNames(ctx.companyId, list.flatMap((t) => [t.assigneeId, t.createdById]));
  return {
    ...paginate(list.map((t) => toTicketRow(t, names)), total, p.page, p.per_page),
    sort: p.sort.raw,
    search: p.search,
    perPage: p.per_page,
    stats: { open, urgent, inProgress, resolvedThisMonth: resolvedMonth },
  };
}

export async function getTicket(ctx: StaffContext, id: string) {
  authorize(ctx, "maintenance.view");
  const t = await scopedDb(ctx).maintenanceTicket.findFirst({
    where: { id, deletedAt: null },
    include: { ...listInclude, lease: { select: { id: true, reference: true, status: true } } },
  });
  if (!t) throw new NotFoundError();
  const names = await staffNames(ctx.companyId, [t.assigneeId, t.createdById]);
  return {
    ...toTicketRow(t, names),
    description: t.description,
    resolutionNotes: t.resolutionNotes,
    lease: t.lease,
    startedAt: t.startedAt?.toISOString() ?? null,
    cancelledAt: t.cancelledAt?.toISOString() ?? null,
    updatedAt: t.updatedAt.toISOString(),
  };
}

export type TicketDetail = Awaited<ReturnType<typeof getTicket>>;

/** Property / unit choices for the New Ticket sheet (long-term units only). */
export async function ticketFormDeps(ctx: StaffContext) {
  const props = await scopedDb(ctx).property.findMany({
    where: { deletedAt: null, units: { some: { kind: { in: ["long_term", "both"] }, deletedAt: null } } },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      units: {
        where: { kind: { in: ["long_term", "both"] }, deletedAt: null },
        orderBy: { name: "asc" },
        select: { id: true, name: true, status: true, leases: { where: { status: "active" }, select: { tenants: { where: { isPrimary: true }, select: { tenant: { select: { firstName: true, lastName: true } } } } } } },
      },
    },
  });
  return props.map((p) => ({
    id: p.id,
    name: p.name,
    units: p.units.map((u) => ({ id: u.id, name: u.name, status: u.status, tenant: u.leases[0]?.tenants[0] ? fullName(u.leases[0].tenants[0].tenant) : null })),
  }));
}

export type TicketFormDeps = Awaited<ReturnType<typeof ticketFormDeps>>;

/** Who may do what on tickets (for buttons and menus). */
export function ticketCan(ctx: StaffContext) {
  return {
    create: can(ctx, "maintenance.create"),
    update: can(ctx, "maintenance.update"),
    assign: can(ctx, "maintenance.assign"),
    delete: can(ctx, "maintenance.delete"),
  };
}

