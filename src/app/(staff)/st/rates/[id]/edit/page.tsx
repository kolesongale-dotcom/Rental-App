import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { NotFoundError } from "@/lib/permissions/context";
import { centsToInput } from "@/lib/money";
import { getRatePlan, ratePlanFormDeps } from "@/server/st/rates";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { PageBody, PageHeader } from "@/components/st/ui";
import { RatePlanForm } from "@/components/st/rate-widgets";

export const metadata: Metadata = { title: "Edit rate plan" };

export default async function EditRatePlanPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "rates.manage")) return <NoAccess />;
  const { id } = await params;
  const p = await getRatePlan(ctx, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const deps = await ratePlanFormDeps(ctx);
  const pct = (bps: number) => (bps ? String(bps / 100) : "");
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Rates", href: "/st/rates" }, { title: p.name, href: `/st/rates/${p.id}` }, { title: "Edit" }]} />
      <PageHeader back={{ href: `/st/rates/${p.id}`, label: p.name }} title={`Edit ${p.name}`} />
      <PageBody className="max-w-3xl">
        <RatePlanForm
          planId={p.id}
          listings={[{ id: p.listing.id, label: `${p.listing.title} · ${p.listing.property.name}` }]}
          policies={deps.policies}
          initial={{ listingId: p.listing.id, name: p.name, baseNightly: centsToInput(p.baseNightlyCents), minStay: p.minStay ? String(p.minStay) : "", maxStay: p.maxStay ? String(p.maxStay) : "", weeklyDiscount: pct(p.weeklyDiscountBps), monthlyDiscount: pct(p.monthlyDiscountBps), cancellationPolicyId: p.cancellationPolicyId ?? "", isDefault: p.isDefault }}
        />
      </PageBody>
    </>
  );
}
