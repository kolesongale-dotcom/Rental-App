import "server-only";
import type { StaffContext } from "@/lib/permissions/context";
import { can } from "@/lib/permissions/authorize";
import { assignableStaff, ticketCan, ticketFormDeps } from "@/server/lt/maintenance";
import type { StaffByProperty } from "@/components/lt/tickets-table";

/** Sheets and menus need: property/unit choices and, per property, who can be assigned. */
export async function ticketDeps(ctx: StaffContext) {
  const formDeps = await ticketFormDeps(ctx);
  const tc = ticketCan(ctx);
  const staff: StaffByProperty = {};
  if (tc.update || tc.assign) {
    const lists = await Promise.all(formDeps.map((p) => assignableStaff(ctx, p.id)));
    formDeps.forEach((p, i) => (staff[p.id] = lists[i]));
  }
  return { formDeps, staff, can: tc, selfId: ctx.userId, canView: can(ctx, "maintenance.view") };
}
