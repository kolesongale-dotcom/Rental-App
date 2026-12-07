import type { StaffContext } from "./context";

/** No privilege escalation: only an owner hands out Owner; nobody grants more than they hold. */
export function canAssignRole(ctx: Pick<StaffContext, "role" | "permissions">, roleKey: string, permissions: string[]) {
  if (roleKey === "owner") return ctx.role.key === "owner";
  return permissions.every((p) => ctx.permissions.has(p));
}
