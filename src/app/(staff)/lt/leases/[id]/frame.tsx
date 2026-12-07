import "server-only";
import type { ReactNode } from "react";
import { can } from "@/lib/permissions/authorize";
import type { StaffContext } from "@/lib/permissions/context";
import { orNotFound } from "@/lib/page-guard";
import { getLease } from "@/server/lt/leases";
import { leasableUnits } from "@/server/portfolio";
import { companyToday } from "@/server/company";
import { paymentDeps } from "@/server/lt/payments";
import { ModuleHeader, type Crumb } from "@/components/shell/page-header";
import { EntityWorkspaceLayout, WorkspaceTabs } from "@/components/shared/entity-workspace-layout";
import { StatusBadge } from "@/components/shared/status-badge";
import { LeaseActions } from "./lease-actions";

/** Lease workspace frame: header, badges, actions and tabs (OpenKOS leases layout). */
export async function loadLeaseFrame(ctx: StaffContext, id: string) {
  const lease = await orNotFound(getLease(ctx, id));
  const actionCan = {
    update: can(ctx, "leases.update"),
    renew: can(ctx, "leases.renew"),
    moveOut: can(ctx, "leases.move_out"),
    transfer: can(ctx, "leases.move_out") && can(ctx, "leases.create"),
    invoice: can(ctx, "invoices.adjust") && lease.status !== "renewed",
  };
  const [today, units, deps] = await Promise.all([
    companyToday(ctx.companyId),
    actionCan.transfer ? leasableUnits(ctx) : Promise.resolve([]),
    can(ctx, "payments.create") && can(ctx, "payments.view") ? paymentDeps(ctx, id) : Promise.resolve(null),
  ]);
  const payment = deps && deps.canRecord && deps.openInvoices.length > 0 ? deps : null;
  return { lease, today, units, actionCan, payment, showPayments: can(ctx, "payments.view") };
}

export function LeaseFrame({
  data,
  active,
  crumbs = [],
  children,
}: {
  data: Awaited<ReturnType<typeof loadLeaseFrame>>;
  active: "overview" | "invoices" | "payments" | "documents";
  crumbs?: Crumb[];
  children: ReactNode;
}) {
  const { lease, today, units, actionCan, payment, showPayments } = data;
  const base = `/lt/leases/${lease.id}`;
  return (
    <>
      <ModuleHeader crumbs={[{ title: "Leases", href: "/lt/leases" }, { title: lease.reference, href: base }, ...crumbs]} />
      <EntityWorkspaceLayout
        title={`Lease ${lease.reference}`}
        subtitle={`${lease.tenants.map((t) => t.name).join(", ")} · ${lease.property.name}, ${lease.unit.name}`}
        backHref="/lt/leases"
        backLabel="Back to leases"
        badges={
          <>
            <StatusBadge domain="lease" value={lease.status} />
            {lease.rentStatus && <StatusBadge domain="rent" value={lease.rentStatus} />}
          </>
        }
        actions={<LeaseActions lease={lease} settlement={lease.depositSettlement} can={actionCan} units={units} today={today} payment={payment} />}
      >
        <WorkspaceTabs
          active={active}
          tabs={[
            { key: "overview", label: "Overview", href: base },
            { key: "invoices", label: "Invoices", href: `${base}/invoices` },
            ...(showPayments ? [{ key: "payments", label: "Payments", href: `${base}/payments` }] : []),
            { key: "documents", label: "Documents", href: `${base}/documents` },
          ]}
        />
        {children}
      </EntityWorkspaceLayout>
    </>
  );
}
