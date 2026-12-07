import "server-only";
import { can } from "@/lib/permissions/authorize";
import type { StaffContext } from "@/lib/permissions/context";
import { companyToday } from "@/server/company";
import { leasableUnits } from "@/server/portfolio";
import { assignableTenants } from "@/server/lt/tenants";
import type { LeaseCan } from "@/components/lt/leases-table";

/** What the lease sheets need: unit and tenant pickers (only when the user can use them), today, permissions. */
export async function leaseSheetDeps(ctx: StaffContext) {
  const leaseCan: LeaseCan = {
    create: can(ctx, "leases.create") && can(ctx, "tenants.view"),
    renew: can(ctx, "leases.renew"),
    moveOut: can(ctx, "leases.move_out"),
  };
  const [today, units, tenants] = await Promise.all([
    companyToday(ctx.companyId),
    leaseCan.create || leaseCan.moveOut ? leasableUnits(ctx) : Promise.resolve([]),
    leaseCan.create ? assignableTenants(ctx) : Promise.resolve([]),
  ]);
  return { can: leaseCan, today, units, tenants };
}
