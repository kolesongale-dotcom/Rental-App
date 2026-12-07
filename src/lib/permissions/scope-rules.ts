/**
 * Which models are property-scoped, and how. Pure, so a unit test can check
 * that every Prisma model is classified (a new model fails the test until it
 * is added to one of the two lists).
 */
import type { StaffContext } from "./context";

type Ctx = Pick<StaffContext, "companyId" | "propertyScope">;
type Where = Record<string, unknown>;

export const PROPERTY_SCOPED_MODELS = {
  Property: (ctx: Ctx): Where =>
    ctx.propertyScope.all
      ? { companyId: ctx.companyId }
      : { companyId: ctx.companyId, id: { in: [...ctx.propertyScope.ids] } },
  Unit: (ctx: Ctx): Where =>
    ctx.propertyScope.all
      ? { property: { companyId: ctx.companyId } }
      : { property: { companyId: ctx.companyId }, propertyId: { in: [...ctx.propertyScope.ids] } },
} as const;

export type ScopedModel = keyof typeof PROPERTY_SCOPED_MODELS;

/** Models that hold no property data, or are only touched by auth/admin code with its own checks. */
export const GLOBAL_MODELS = [
  "Company",
  "User",
  "Session",
  "Invitation",
  "PasswordReset",
  "RateLimit",
  "Role",
  "RolePermission",
  "Membership",
  "PropertyAccess",
  "AuditLog",
  "OutboundEmail",
] as const;

export function isScopedModel(model: string): model is ScopedModel {
  return Object.prototype.hasOwnProperty.call(PROPERTY_SCOPED_MODELS, model);
}

/** Merge the scope filter into a where clause without dropping unique keys. */
export function withScope(where: Where | undefined, scope: Where): Where {
  const existing = where ?? {};
  const and = existing.AND === undefined ? [] : Array.isArray(existing.AND) ? existing.AND : [existing.AND];
  return { ...existing, AND: [...and, scope] };
}

/** Extract the target propertyId from a Unit create/update payload, if it sets one. */
export function targetPropertyId(data: unknown): string | undefined {
  if (!data || typeof data !== "object") return undefined;
  const d = data as Record<string, unknown>;
  if (typeof d.propertyId === "string") return d.propertyId;
  const rel = d.property as { connect?: { id?: unknown } } | undefined;
  if (rel && typeof rel === "object") {
    if (rel.connect && typeof rel.connect.id === "string") return rel.connect.id;
    return "__nested_property_write__"; // create/connectOrCreate through a unit: never allowed
  }
  return undefined;
}
