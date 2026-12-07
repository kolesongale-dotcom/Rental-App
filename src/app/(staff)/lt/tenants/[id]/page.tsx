import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { formatISODate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { billingLabel } from "@/lib/leases/schedule";
import { NoAccess } from "@/components/shell/no-access";
import { termText } from "@/components/lt/lease-format";
import { portalAccess } from "@/server/portal/auth";
import { TenantFrame, loadTenantFrame } from "./frame";
import { PortalAccessPanel } from "./portal-access";

export const metadata: Metadata = { title: "Tenant" };

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-4 py-2.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium">{children || <span className="font-normal text-muted-foreground">—</span>}</dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
      <h2 className="border-b px-4 py-3 text-sm font-semibold">{title}</h2>
      <dl className="divide-y">{children}</dl>
    </section>
  );
}

export default async function TenantOverviewPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "tenants.view")) return <NoAccess />;
  const { id } = await params;
  const [data, access] = await Promise.all([loadTenantFrame(ctx, id), portalAccess(ctx, id)]);
  const t = data.tenant;
  const l = t.activeLease;
  return (
    <TenantFrame ctx={ctx} data={data} active="overview">
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <Section title="Contact">
            <Row label="Phone">{t.phone && <a href={`tel:${t.phone.replace(/\D/g, "")}`} className="hover:underline">{t.phone}</a>}</Row>
            <Row label="Email">{t.email && <a href={`mailto:${t.email}`} className="hover:underline">{t.email}</a>}</Row>
            <Row label="Date of birth">{t.dateOfBirth && formatISODate(t.dateOfBirth)}</Row>
          </Section>
          <Section title="Emergency contact">
            <Row label="Name">{t.emergencyContactName}</Row>
            <Row label="Phone">{t.emergencyContactPhone}</Row>
          </Section>
          {t.notes && (
            <section className="rounded-xl border bg-card p-4 shadow-xs">
              <h2 className="mb-2 text-sm font-semibold">Notes</h2>
              <p className="text-sm whitespace-pre-wrap text-muted-foreground">{t.notes}</p>
            </section>
          )}
        </div>
        <div className="space-y-6">
          <Section title="Current lease">
            {l ? (
              <>
                <Row label="Lease">
                  <Link href={`/lt/leases/${l.id}`} className="font-mono text-xs hover:underline">
                    {l.reference}
                  </Link>
                </Row>
                <Row label="Unit">
                  <Link href={`/lt/properties/${l.property.id}/units/${l.unit.id}`} className="hover:underline">
                    {l.property.name} · {l.unit.name}
                  </Link>
                </Row>
                <Row label="Term">{termText(l)}</Row>
                <Row label="Rent">
                  <span className="tabular-nums">
                    {formatCents(l.rentCents)}
                    {billingLabel(l.billingInterval, l.billingCount)}
                  </span>
                </Row>
                <Row label="Role">{l.isPrimary ? "Primary tenant" : "Co-tenant"}</Row>
                {l.tenants.length > 1 && (
                  <Row label="Shared with">
                    {l.tenants
                      .filter((x) => x.id !== t.id)
                      .map((x) => x.name)
                      .join(", ")}
                  </Row>
                )}
              </>
            ) : (
              <p className="px-4 py-6 text-center text-sm text-muted-foreground">No active lease.</p>
            )}
          </Section>
          <PortalAccessPanel tenantId={t.id} access={access} canInvite={can(ctx, "tenants.invite")} />
        </div>
      </div>
    </TenantFrame>
  );
}
