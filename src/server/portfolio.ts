import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { authorize } from "@/lib/permissions/authorize";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import type { UnitKind } from "@/generated/prisma/client";

/**
 * Property and unit data access. Every function takes the caller's context,
 * checks the permission, and reads through scopedDb so rows outside the
 * caller's properties are invisible (404, never 403, so nothing leaks).
 */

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

export async function getProperty(ctx: StaffContext, id: string) {
  authorize(ctx, "properties.view");
  const property = await scopedDb(ctx).property.findFirst({
    where: { id, deletedAt: null },
    include: { units: { where: { deletedAt: null }, orderBy: { name: "asc" } } },
  });
  if (!property) throw new NotFoundError();
  return property;
}

export const propertyUpdateInput = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(120),
  notes: z.string().trim().max(2000).optional(),
});

export async function updateProperty(ctx: StaffContext, id: string, input: z.input<typeof propertyUpdateInput>, ip?: string) {
  authorize(ctx, "properties.update", { propertyId: id });
  const data = propertyUpdateInput.parse(input);
  const { count } = await scopedDb(ctx).property.updateMany({ where: { id, deletedAt: null }, data });
  if (count !== 1) throw new NotFoundError();
  await audit({ action: "properties.update", actorId: ctx.userId, companyId: ctx.companyId, targetType: "property", targetId: id, propertyId: id, ip });
}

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

export async function getUnit(ctx: StaffContext, id: string) {
  authorize(ctx, "units.view");
  const unit = await scopedDb(ctx).unit.findFirst({ where: { id, deletedAt: null }, include: { property: true } });
  if (!unit) throw new NotFoundError();
  return unit;
}

/** Property switcher: names of every accessible property. */
export async function switcherProperties(ctx: StaffContext) {
  return scopedDb(ctx).property.findMany({
    where: { deletedAt: null, status: { not: "archived" } },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
}
