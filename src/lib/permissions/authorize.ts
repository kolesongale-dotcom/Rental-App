import { ForbiddenError, NotFoundError, type StaffContext } from "./context";
import { PERMISSION_GROUPS, type GroupKey } from "./catalog";

export function can(ctx: Pick<StaffContext, "permissions">, permission: string): boolean {
  return ctx.permissions.has(permission);
}

export function canAny(ctx: Pick<StaffContext, "permissions">, permissions: readonly string[]): boolean {
  return permissions.some((p) => ctx.permissions.has(p));
}

export function canProperty(ctx: Pick<StaffContext, "propertyScope">, propertyId: string): boolean {
  return ctx.propertyScope.all || ctx.propertyScope.ids.includes(propertyId);
}

/**
 * The single permission gate. Throws ForbiddenError when the role lacks the
 * permission, NotFoundError when the property is outside the user's access.
 */
export function authorize(
  ctx: Pick<StaffContext, "permissions" | "propertyScope">,
  permission: string,
  opts: { propertyId?: string | null } = {},
): void {
  if (!ctx.permissions.has(permission)) throw new ForbiddenError();
  if (opts.propertyId != null && !canProperty(ctx, opts.propertyId)) throw new NotFoundError();
}

export function canUseModule(ctx: Pick<StaffContext, "permissions">, group: GroupKey): boolean {
  const g = PERMISSION_GROUPS.find((x) => x.key === group);
  return !!g && g.permissions.some((x) => ctx.permissions.has(x.key));
}

/** Resolve a membership's property scope from its role permissions and access rows. */
export function resolveScope(permissions: ReadonlySet<string>, accessPropertyIds: readonly string[]) {
  return permissions.has("properties.all")
    ? ({ all: true } as const)
    : ({ all: false, ids: [...accessPropertyIds] } as const);
}
