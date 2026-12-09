import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { authorize } from "@/lib/permissions/authorize";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import { fromDb, isISODate, toDb, type ISODate } from "@/lib/dates";
import { parseDollars } from "@/lib/money";
import type { Prisma, PropertyType, UnitKind, UnitStatus } from "@/generated/prisma/client";
import { companyToday, slugify } from "./company";
import { ValidationError } from "./errors";
import { checkDualModeTerms, DUAL_MODE_TERMS, holdLeaseNights, rethrowOverlap } from "./lt/lease-calendar";
import { paginate, tableParams } from "./table";

/**
 * Property, unit and unit-rate data access. Every function takes the caller's
 * context, checks the permission, and reads through scopedDb so rows outside
 * the caller's properties are invisible (404, never 403, so nothing leaks).
 * Adapted from OpenKOS (Apache-2.0) property/unit controllers and actions.
 */

export const PROPERTY_TYPES: { value: PropertyType; label: string }[] = [
  { value: "single_family", label: "Single-family home" },
  { value: "duplex", label: "Duplex" },
  { value: "multifamily", label: "Multifamily" },
  { value: "condo", label: "Condo" },
  { value: "townhouse", label: "Townhouse" },
  { value: "other", label: "Other" },
];

export const US_STATES = [
  "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "DC", "FL", "GA", "HI", "ID", "IL", "IN", "IA", "KS", "KY", "LA", "ME",
  "MD", "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ", "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI",
  "SC", "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY",
] as const;

// ───────────────────────── Properties ─────────────────────────

export async function listProperties(ctx: StaffContext, opts: { search?: string } = {}) {
  authorize(ctx, "properties.view");
  const search = opts.search?.trim();
  return scopedDb(ctx).property.findMany({
    where: {
      deletedAt: null,
      ...(search ? { OR: [{ name: { contains: search, mode: "insensitive" } }, { city: { contains: search, mode: "insensitive" } }] } : {}),
    },
    orderBy: { name: "asc" },
    include: { _count: { select: { units: { where: { deletedAt: null } } } } },
  });
}

export const propertyListParams = tableParams(["name", "type", "city", "units", "occupied"] as const, "name");
const propertyStatusFilter = z.enum(["active", "archived"]);
const propertyTypeFilter = z.enum(["single_family", "duplex", "multifamily", "condo", "townhouse", "other"]);

export type PropertyRow = {
  id: string;
  name: string;
  type: PropertyType;
  status: "active" | "archived";
  address1: string;
  address2: string | null;
  city: string;
  state: string;
  zip: string;
  phone: string | null;
  notes: string | null;
  units: number;
  occupied: number;
  tenants: number;
};

const csv = (v: string | undefined) => (v ? v.split(",").filter(Boolean) : []);

/** Properties list (OpenKOS properties index): long-term unit counts, occupancy and tenants. */
export async function propertyTable(ctx: StaffContext, raw: Record<string, string>) {
  authorize(ctx, "properties.view");
  const p = propertyListParams.parse(raw);
  const statuses = csv(raw.status).filter((s) => propertyStatusFilter.safeParse(s).success);
  const types = csv(raw.type).filter((s) => propertyTypeFilter.safeParse(s).success) as PropertyType[];
  const where: Prisma.PropertyWhereInput = {
    deletedAt: null,
    ...(statuses.length === 1 ? { status: statuses[0] === "archived" ? "archived" : { not: "archived" } } : {}),
    ...(types.length ? { type: { in: types } } : {}),
    ...(p.search
      ? {
          OR: [
            { name: { contains: p.search, mode: "insensitive" } },
            { city: { contains: p.search, mode: "insensitive" } },
            { address1: { contains: p.search, mode: "insensitive" } },
            { zip: { startsWith: p.search } },
          ],
        }
      : {}),
  };
  const sdb = scopedDb(ctx);
  const rows = await sdb.property.findMany({
    where,
    include: {
      units: {
        where: { deletedAt: null, kind: { in: ["long_term", "both"] } },
        select: { status: true, leases: { where: { status: "active" }, select: { _count: { select: { tenants: true } } } } },
      },
    },
  });
  let data: PropertyRow[] = rows.map((r) => ({
    id: r.id,
    name: r.name,
    type: r.type,
    status: r.status === "archived" ? "archived" : "active",
    address1: r.address1,
    address2: r.address2,
    city: r.city,
    state: r.state,
    zip: r.zip,
    phone: r.phone,
    notes: r.notes,
    units: r.units.length,
    occupied: r.units.filter((u) => u.leases.length > 0).length,
    tenants: r.units.reduce((n, u) => n + u.leases.reduce((m, l) => m + l._count.tenants, 0), 0),
  }));
  const dir = p.sort.desc ? -1 : 1;
  const key = p.sort.col;
  data.sort((a, b) => {
    const av = a[key];
    const bv = b[key];
    return (typeof av === "number" ? av - (bv as number) : String(av).localeCompare(String(bv))) * dir;
  });
  const total = data.length;
  data = data.slice((p.page - 1) * p.per_page, p.page * p.per_page);
  return { ...paginate(data, total, p.page, p.per_page), sort: p.sort.raw, search: p.search, perPage: p.per_page };
}

export async function getProperty(ctx: StaffContext, id: string) {
  authorize(ctx, "properties.view");
  const property = await scopedDb(ctx).property.findFirst({
    where: { id, deletedAt: null },
    include: { units: { where: { deletedAt: null }, orderBy: { name: "asc" } } },
  });
  if (!property) throw new NotFoundError();
  return property;
}

/** Property workspace header + overview statistics. */
export async function getPropertyWorkspace(ctx: StaffContext, id: string) {
  const property = await getProperty(ctx, id);
  const sdb = scopedDb(ctx);
  const ltUnits = property.units.filter((u) => u.kind !== "short_term");
  const activeLeases = await sdb.lease.findMany({
    where: { propertyId: id, status: "active" },
    select: { unitId: true, _count: { select: { tenants: true } } },
  });
  return {
    property,
    stats: {
      units: ltUnits.length,
      occupied: new Set(activeLeases.map((l) => l.unitId)).size,
      tenants: activeLeases.reduce((n, l) => n + l._count.tenants, 0),
    },
  };
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : null));

export const propertyInput = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(120),
  type: propertyTypeFilter,
  address1: z.string().trim().min(1, "Enter the street address.").max(200),
  address2: optionalText(200),
  city: z.string().trim().min(1, "Enter the city.").max(100),
  state: z.enum(US_STATES, { message: "Choose a state." }),
  zip: z.string().trim().regex(/^\d{5}(-\d{4})?$/, "Enter a 5-digit ZIP code."),
  phone: optionalText(30),
  notes: optionalText(4000),
});

export async function createProperty(ctx: StaffContext, input: z.input<typeof propertyInput>, ip?: string) {
  authorize(ctx, "properties.create");
  const data = propertyInput.parse(input);
  const sdb = scopedDb(ctx);
  const base = slugify(data.name);
  let slug = base;
  for (let i = 2; await sdb.property.findFirst({ where: { slug }, select: { id: true } }); i++) slug = `${base}-${i}`;
  const property = await sdb.property.create({ data: { ...data, slug, companyId: ctx.companyId } });
  await audit({ action: "properties.create", actorId: ctx.userId, companyId: ctx.companyId, targetType: "property", targetId: property.id, propertyId: property.id, ip });
  return property;
}

/** Edit property details. Accepts a partial update (the JSON API sends only changed fields). */
export async function updateProperty(ctx: StaffContext, id: string, input: Partial<z.input<typeof propertyInput>>, ip?: string) {
  authorize(ctx, "properties.update", { propertyId: id });
  const data = propertyInput.partial().strict().parse(input);
  const { count } = await scopedDb(ctx).property.updateMany({ where: { id, deletedAt: null }, data });
  if (count !== 1) throw new NotFoundError();
  await audit({ action: "properties.update", actorId: ctx.userId, companyId: ctx.companyId, targetType: "property", targetId: id, propertyId: id, ip });
}

/** Archive (OpenKOS: soft delete → "Archived"). Blocked while a lease is active. */
export async function archiveProperty(ctx: StaffContext, id: string, ip?: string) {
  authorize(ctx, "properties.delete", { propertyId: id });
  const sdb = scopedDb(ctx);
  await getProperty(ctx, id);
  if (await sdb.lease.count({ where: { propertyId: id, status: "active" } })) {
    throw new ValidationError("This property has active leases. Move the tenants out first.");
  }
  await sdb.property.updateMany({ where: { id }, data: { status: "archived" } });
  await audit({ action: "properties.archive", actorId: ctx.userId, companyId: ctx.companyId, targetType: "property", targetId: id, propertyId: id, ip });
}

export async function restoreProperty(ctx: StaffContext, id: string, ip?: string) {
  authorize(ctx, "properties.update", { propertyId: id });
  await getProperty(ctx, id);
  await scopedDb(ctx).property.updateMany({ where: { id }, data: { status: "active" } });
  await audit({ action: "properties.restore", actorId: ctx.userId, companyId: ctx.companyId, targetType: "property", targetId: id, propertyId: id, ip });
}

/** Property switcher: names of every accessible property. */
export async function switcherProperties(ctx: StaffContext) {
  return scopedDb(ctx).property.findMany({
    where: { deletedAt: null, status: { not: "archived" } },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
}

// ───────────────────────── Units ─────────────────────────

export async function listUnits(ctx: StaffContext, opts: { propertyId?: string; kind?: UnitKind } = {}) {
  authorize(ctx, "units.view", { propertyId: opts.propertyId });
  return scopedDb(ctx).unit.findMany({
    where: {
      deletedAt: null,
      ...(opts.propertyId ? { propertyId: opts.propertyId } : {}),
      ...(opts.kind ? { kind: opts.kind } : {}),
    },
    orderBy: [{ property: { name: "asc" } }, { name: "asc" }],
    include: { property: { select: { id: true, name: true } } },
  });
}

export const unitListParams = tableParams(["name", "floor", "status", "capacity", "size"] as const, "name");
const unitStatuses = ["available", "occupied", "maintenance", "unavailable"] as const;
const unitKinds = ["long_term", "short_term", "both"] as const;
type Kind = (typeof unitKinds)[number];

/** Records that tie a unit to its kind; a unit with any of them can't switch kinds (it would orphan them). */
// Live listings only: archiving a listing sets its status, so an archived one no longer counts.
const kindRecordCount = {
  select: { leases: true, rates: true, listings: { where: { deletedAt: null, status: { not: "archived" } } }, reservations: true },
} as const;
type KindCounts = { leases: number; rates: number; listings: number; reservations: number };
const TO_SHORT_BLOCKED = "This unit has long-term records. Archive them before making it short-term.";
const TO_LONG_BLOCKED = "This unit has short-term records. Archive its listing before making it long-term.";
/**
 * Why the unit can't become `to`, or null. "Both" (D-081) keeps every record, so any unit can
 * become it; leaving "Both" drops one side and follows the same rules as before.
 */
export function kindChangeBlock(c: KindCounts, to: Kind) {
  if (to === "short_term" && (c.leases > 0 || c.rates > 0)) return TO_SHORT_BLOCKED;
  if (to === "long_term" && (c.listings > 0 || c.reservations > 0)) return TO_LONG_BLOCKED;
  return null;
}
const kindChoices = (c: KindCounts, from: Kind) => unitKinds.filter((k) => k === from || kindChangeBlock(c, k) === null);

const currentRate = (on: ISODate) =>
  ({
    where: { effectiveFrom: { lte: toDb(on) }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: toDb(on) } }] },
    orderBy: { effectiveFrom: "desc" },
    take: 1,
  }) satisfies Prisma.Unit$ratesArgs;

const activeLeaseInclude = {
  where: { status: "active" },
  take: 1,
  include: {
    tenants: { include: { tenant: { select: { id: true, firstName: true, lastName: true, phone: true } } }, orderBy: { isPrimary: "desc" } },
  },
} satisfies Prisma.Unit$leasesArgs;

export type UnitRow = Awaited<ReturnType<typeof unitTable>>["data"][number];

/** A property's units, long- and short-term (OpenKOS property → Units tab), including archived ones. */
export async function unitTable(ctx: StaffContext, propertyId: string, raw: Record<string, string>) {
  authorize(ctx, "units.view", { propertyId });
  await getProperty(ctx, propertyId);
  const p = unitListParams.parse(raw);
  const statuses = csv(raw.status).filter((s) => (unitStatuses as readonly string[]).includes(s) || s === "archived");
  const today = await companyToday(ctx.companyId);
  const live = statuses.filter((s) => s !== "archived") as UnitStatus[];
  const where: Prisma.UnitWhereInput = {
    propertyId,
    ...(statuses.length === 0
      ? {}
      : { OR: [...(live.length ? [{ deletedAt: null, status: { in: live } }] : []), ...(statuses.includes("archived") ? [{ deletedAt: { not: null } }] : [])] }),
    ...(p.search ? { AND: [{ OR: [{ name: { contains: p.search, mode: "insensitive" } }, { floorLabel: { contains: p.search, mode: "insensitive" } }] }] } : {}),
  };
  const orderBy: Prisma.UnitOrderByWithRelationInput = {
    name: { name: "name" as const },
    floor: { floorLabel: "floorLabel" as const },
    status: { status: "status" as const },
    capacity: { capacity: "capacity" as const },
    size: { squareFeet: "squareFeet" as const },
  }[p.sort.col] as never;
  const dir = p.sort.desc ? "desc" : "asc";
  const sdb = scopedDb(ctx);
  const [total, rows] = await Promise.all([
    sdb.unit.count({ where }),
    sdb.unit.findMany({
      where,
      orderBy: [{ deletedAt: { sort: "asc", nulls: "first" } }, Object.fromEntries(Object.keys(orderBy).map((k) => [k, dir])), { name: "asc" }],
      skip: (p.page - 1) * p.per_page,
      take: p.per_page,
      include: { rates: currentRate(today), leases: activeLeaseInclude, _count: kindRecordCount },
    }),
  ]);
  const data = rows.map(toUnitView);
  return { ...paginate(data, total, p.page, p.per_page), sort: p.sort.raw, search: p.search, perPage: p.per_page };
}

type UnitWithExtras = Prisma.UnitGetPayload<{ include: { rates: true; leases: typeof activeLeaseInclude } }> & { _count: KindCounts };

function toUnitView(u: UnitWithExtras) {
  const lease = u.leases[0] ?? null;
  const rate = u.rates[0] ?? null;
  return {
    id: u.id,
    propertyId: u.propertyId,
    name: u.name,
    kind: u.kind,
    /** False when the unit has records of its kind; the form then locks the kind field. */
    canChangeKind: kindChoices(u._count, u.kind).length > 1,
    /** The types this unit may switch to (its own included). */
    kindChoices: kindChoices(u._count, u.kind),
    floorLabel: u.floorLabel,
    status: u.status,
    archived: u.deletedAt !== null,
    capacity: u.capacity,
    bedrooms: u.bedrooms,
    bathroomsHalfUnits: u.bathroomsHalfUnits,
    squareFeet: u.squareFeet,
    isWholeProperty: u.isWholeProperty,
    description: u.description,
    notes: u.notes,
    updatedAt: u.updatedAt.toISOString(),
    rate: rate ? { amountCents: rate.amountCents, interval: rate.interval, intervalCount: rate.intervalCount } : null,
    activeLease: lease
      ? {
          id: lease.id,
          reference: lease.reference,
          tenants: lease.tenants.map((t) => ({
            id: t.tenant.id,
            name: `${t.tenant.firstName} ${t.tenant.lastName}`,
            phone: t.tenant.phone,
            isPrimary: t.isPrimary,
          })),
        }
      : null,
  };
}

export type UnitView = ReturnType<typeof toUnitView>;

export async function getUnit(ctx: StaffContext, id: string) {
  authorize(ctx, "units.view");
  const unit = await scopedDb(ctx).unit.findFirst({ where: { id, deletedAt: null }, include: { property: true } });
  if (!unit) throw new NotFoundError();
  return unit;
}

/** Unit workspace: the unit (either kind) with its property, current rate and active lease. */
export async function getUnitWorkspace(ctx: StaffContext, propertyId: string, unitId: string) {
  authorize(ctx, "units.view", { propertyId });
  const today = await companyToday(ctx.companyId);
  const unit = await scopedDb(ctx).unit.findFirst({
    where: { id: unitId, propertyId, deletedAt: null },
    include: { property: true, rates: currentRate(today), leases: activeLeaseInclude, _count: kindRecordCount },
  });
  if (!unit) throw new NotFoundError();
  return { property: unit.property, unit: toUnitView(unit), season: unit.kind === "both" ? await seasonBoundary(ctx, unit.id, today) : null };
}

/** For a unit that is both leased and booked nightly (D-081): the current or next lease, and the next guest stay. */
async function seasonBoundary(ctx: StaffContext, unitId: string, today: ISODate) {
  const sdb = scopedDb(ctx);
  const upcoming = { unitId, status: "active" as const, endDate: { gt: toDb(today) } };
  const [lease, stay] = await Promise.all([
    sdb.calendarBlock.findFirst({
      where: { ...upcoming, reason: "lease" },
      orderBy: { startDate: "asc" },
      select: { startDate: true, endDate: true, lease: { select: { id: true, reference: true, endDate: true, primaryTenant: { select: { firstName: true, lastName: true } } } } },
    }),
    sdb.calendarBlock.findFirst({
      where: { ...upcoming, reason: "reservation", startDate: { gte: toDb(today) } },
      orderBy: { startDate: "asc" },
      select: { startDate: true, endDate: true, reservation: { select: { id: true, confirmationCode: true, guest: { select: { firstName: true, lastName: true } } } } },
    }),
  ]);
  return {
    today,
    lease: lease?.lease
      ? { id: lease.lease.id, reference: lease.lease.reference, tenant: `${lease.lease.primaryTenant.firstName} ${lease.lease.primaryTenant.lastName}`, startDate: fromDb(lease.startDate), lastDay: fromDb(lease.lease.endDate) ?? fromDb(lease.endDate) }
      : null,
    stay: stay?.reservation
      ? { id: stay.reservation.id, code: stay.reservation.confirmationCode, guest: `${stay.reservation.guest.firstName} ${stay.reservation.guest.lastName}`, checkIn: fromDb(stay.startDate), checkOut: fromDb(stay.endDate) }
      : null,
  };
}

const optionalInt = (min: number, max: number, label: string) =>
  z
    .union([z.literal(""), z.coerce.number().int(`${label} must be a whole number.`).min(min, `${label} must be at least ${min}.`).max(max)])
    .optional()
    .transform((v) => (v === "" || v === undefined ? null : v));

export const unitInput = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(80),
  floorLabel: optionalText(40),
  capacity: optionalInt(1, 50, "Capacity"),
  bedrooms: optionalInt(0, 50, "Bedrooms"),
  bathrooms: z
    .union([z.literal(""), z.coerce.number().min(0).max(50).multipleOf(0.5, "Use whole or half baths (e.g. 1.5).")])
    .optional()
    .transform((v) => (v === "" || v === undefined ? null : Math.round(v * 2))),
  squareFeet: optionalInt(0, 1_000_000, "Size"),
  status: z.enum(unitStatuses),
  kind: z.enum(unitKinds).default("long_term"),
  isWholeProperty: z.boolean().default(false),
  description: optionalText(4000),
  notes: optionalText(4000),
});

function unitData(d: z.output<typeof unitInput>) {
  const { bathrooms, ...rest } = d;
  return { ...rest, bathroomsHalfUnits: bathrooms };
}

export async function createUnit(ctx: StaffContext, propertyId: string, input: z.input<typeof unitInput>, ip?: string) {
  authorize(ctx, "units.create", { propertyId });
  await getProperty(ctx, propertyId);
  const data = unitData(unitInput.parse(input));
  if (data.status === "occupied") throw new ValidationError("A new unit cannot start as occupied. Assign a tenant instead.", "status");
  const sdb = scopedDb(ctx);
  const base = slugify(data.name);
  let slug = base;
  for (let i = 2; await sdb.unit.findFirst({ where: { propertyId, slug }, select: { id: true } }); i++) slug = `${base}-${i}`;
  const unit = await sdb.unit.create({ data: { ...data, propertyId, slug } });
  await audit({ action: "units.create", actorId: ctx.userId, companyId: ctx.companyId, targetType: "unit", targetId: unit.id, propertyId, ip });
  return unit;
}

export async function updateUnit(ctx: StaffContext, propertyId: string, unitId: string, input: z.input<typeof unitInput>, ip?: string) {
  authorize(ctx, "units.update", { propertyId });
  const data = unitData(unitInput.parse(input));
  const sdb = scopedDb(ctx);
  const unit = await sdb.unit.findFirst({
    where: { id: unitId, propertyId, deletedAt: null },
    include: { leases: { where: { status: "active" }, select: { id: true, startDate: true, endDate: true, continuesMonthToMonth: true, reference: true } }, _count: kindRecordCount },
  });
  if (!unit) throw new NotFoundError();
  // The "long_term" default is for creating; an edit that leaves kind out keeps the unit's kind.
  if (input.kind === undefined) data.kind = unit.kind;
  if (data.kind !== unit.kind) {
    const blocked = kindChangeBlock(unit._count, data.kind);
    if (blocked) throw new ValidationError(blocked, "kind");
  }
  const hasLease = unit.leases.length > 0;
  // OpenKOS LeaseStatusValidator: occupancy follows leases, not the form.
  if (hasLease && data.status !== "occupied" && data.status !== "maintenance") {
    throw new ValidationError("This unit has an active lease. Move the tenant out before changing its status.", "status");
  }
  if (!hasLease && data.status === "occupied") {
    throw new ValidationError("Assign a tenant to mark this unit occupied.", "status");
  }
  const becomesBoth = data.kind === "both" && unit.kind !== "both";
  if (becomesBoth) {
    // Its current lease must end and must hold its nights on the calendar from now on (D-081).
    for (const l of unit.leases) {
      try {
        checkDualModeTerms("both", { startDate: fromDb(l.startDate), endDate: l.endDate ? fromDb(l.endDate) : null, continuesMonthToMonth: l.continuesMonthToMonth });
      } catch {
        throw new ValidationError(`Lease ${l.reference} has no fixed end date or continues month-to-month. ${DUAL_MODE_TERMS} Edit the lease first.`, "kind");
      }
    }
  }
  await sdb.$transaction(async (tx) => {
    await tx.unit.update({ where: { id: unitId }, data });
    // The booking page's title is the unit name (D-085).
    if (typeof data.name === "string") await tx.listing.updateMany({ where: { unitId, deletedAt: null }, data: { title: data.name } });
    if (becomesBoth) {
      for (const l of unit.leases) {
        await holdLeaseNights(tx as unknown as Prisma.TransactionClient, { id: l.id, companyId: ctx.companyId, propertyId, unitId, startDate: fromDb(l.startDate), endDate: fromDb(l.endDate)! }, ctx.userId, "kind");
      }
    } else if (unit.kind === "both" && data.kind !== "both") {
      // No short-term side left to protect.
      await tx.calendarBlock.updateMany({ where: { unitId, reason: "lease", status: "active" }, data: { status: "released", releasedAt: new Date(), releasedById: ctx.userId } });
    }
  }).catch(rethrowOverlap);
  await audit({ action: "units.update", actorId: ctx.userId, companyId: ctx.companyId, targetType: "unit", targetId: unitId, propertyId, ip, ...(data.kind !== unit.kind ? { meta: { kind: { from: unit.kind, to: data.kind } } } : {}) });
}

/** Archive a unit (OpenKOS "Delete" = soft delete with Restore). Blocked while leased. */
export async function deleteUnit(ctx: StaffContext, propertyId: string, unitId: string, ip?: string) {
  authorize(ctx, "units.delete", { propertyId });
  const sdb = scopedDb(ctx);
  const unit = await sdb.unit.findFirst({ where: { id: unitId, propertyId, deletedAt: null }, select: { id: true } });
  if (!unit) throw new NotFoundError();
  if (await sdb.lease.count({ where: { unitId, status: "active" } })) {
    throw new ValidationError("This unit has an active lease. Move the tenant out first.");
  }
  await sdb.unit.update({ where: { id: unitId }, data: { deletedAt: new Date() } });
  await audit({ action: "units.delete", actorId: ctx.userId, companyId: ctx.companyId, targetType: "unit", targetId: unitId, propertyId, ip });
}

export async function restoreUnit(ctx: StaffContext, propertyId: string, unitId: string, ip?: string) {
  authorize(ctx, "units.update", { propertyId });
  const { count } = await scopedDb(ctx).unit.updateMany({ where: { id: unitId, propertyId, deletedAt: { not: null } }, data: { deletedAt: null } });
  if (count !== 1) throw new NotFoundError();
  await audit({ action: "units.restore", actorId: ctx.userId, companyId: ctx.companyId, targetType: "unit", targetId: unitId, propertyId, ip });
}

/** Units a lease can be placed in or moved to (not archived, not under maintenance/unavailable). */
export async function leasableUnits(ctx: StaffContext) {
  authorize(ctx, "units.view");
  const today = await companyToday(ctx.companyId);
  const rows = await scopedDb(ctx).unit.findMany({
    where: { deletedAt: null, kind: { in: ["long_term", "both"] }, status: { in: ["available", "occupied"] }, property: { status: { not: "archived" } } },
    orderBy: [{ property: { name: "asc" } }, { name: "asc" }],
    include: {
      property: { select: { id: true, name: true, city: true } },
      rates: currentRate(today),
      leases: { where: { status: "active" }, select: { id: true, _count: { select: { tenants: true } } } },
    },
  });
  return rows.map((u) => ({
    id: u.id,
    name: u.name,
    propertyId: u.propertyId,
    propertyName: u.property.name,
    propertyCity: u.property.city,
    capacity: u.capacity,
    kind: u.kind,
    isWholeProperty: u.isWholeProperty,
    occupied: u.leases[0]?._count.tenants ?? 0,
    hasActiveLease: u.leases.length > 0,
    rate: u.rates[0] ? { amountCents: u.rates[0].amountCents, interval: u.rates[0].interval, intervalCount: u.rates[0].intervalCount } : null,
  }));
}

export type LeasableUnit = Awaited<ReturnType<typeof leasableUnits>>[number];

// ───────────────────────── Unit rates (asking rent) ─────────────────────────

export async function listUnitRates(ctx: StaffContext, propertyId: string, unitId: string) {
  authorize(ctx, "units.view", { propertyId });
  const rates = await scopedDb(ctx).unitRate.findMany({
    where: { unitId, unit: { propertyId } },
    orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
  });
  return rates.map((r) => ({
    id: r.id,
    amountCents: r.amountCents,
    interval: r.interval,
    intervalCount: r.intervalCount,
    effectiveFrom: fromDb(r.effectiveFrom),
    effectiveTo: fromDb(r.effectiveTo),
    note: r.note,
  }));
}

export const rateInput = z.object({
  amount: z.string().transform((v, c) => {
    const cents = parseDollars(v);
    if (cents === null || cents <= 0) {
      c.addIssue({ code: "custom", message: "Enter an amount greater than $0." });
      return z.NEVER;
    }
    return cents;
  }),
  interval: z.enum(["month", "week", "year"]),
  intervalCount: z.coerce.number().int().min(1).max(12).default(1),
  effectiveFrom: z.string().refine(isISODate, "Enter a valid date."),
  note: optionalText(200),
});

/**
 * Set a new asking rent from a date. The previous open rate is closed the day
 * before, so history is kept (OpenKOS rate history). Existing leases keep
 * their own rent: a lease snapshots its rent when it starts.
 */
export async function setUnitRate(ctx: StaffContext, propertyId: string, unitId: string, input: z.input<typeof rateInput>, ip?: string) {
  authorize(ctx, "units.update", { propertyId });
  const d = rateInput.parse(input);
  const sdb = scopedDb(ctx);
  const unit = await sdb.unit.findFirst({ where: { id: unitId, propertyId, deletedAt: null }, select: { id: true, kind: true } });
  if (!unit) throw new NotFoundError();
  if (unit.kind === "short_term") throw new ValidationError("Short-term units are priced on their listing, not with an asking rent.");
  const from = toDb(d.effectiveFrom);
  const dayBefore = new Date(from.getTime() - 86_400_000);
  if (await sdb.unitRate.count({ where: { unitId, effectiveFrom: { gte: from } } })) {
    throw new ValidationError("A rate already starts on or after this date. Pick a later date.", "effectiveFrom");
  }
  await sdb.unit.update({
    where: { id: unitId },
    data: {
      rates: {
        updateMany: { where: { effectiveTo: null }, data: { effectiveTo: dayBefore } },
        create: { amountCents: d.amount, interval: d.interval, intervalCount: d.intervalCount, effectiveFrom: from, note: d.note, createdById: ctx.userId },
      },
    },
  });
  await audit({
    action: "units.rate",
    actorId: ctx.userId,
    companyId: ctx.companyId,
    targetType: "unit",
    targetId: unitId,
    propertyId,
    meta: { amountCents: d.amount, interval: d.interval, effectiveFrom: d.effectiveFrom },
    ip,
  });
}
