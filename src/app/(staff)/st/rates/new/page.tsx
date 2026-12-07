import type { Metadata } from "next";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { ratePlanFormDeps } from "@/server/st/rates";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { PageBody, PageHeader } from "@/components/st/ui";
import { RatePlanForm } from "@/components/st/rate-widgets";

export const metadata: Metadata = { title: "New rate plan" };

export default async function NewRatePlanPage({ searchParams }: { searchParams: Promise<{ listing?: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "rates.manage")) return <NoAccess />;
  const deps = await ratePlanFormDeps(ctx);
  const wanted = (await searchParams).listing;
  const listingId = deps.listings.find((l) => l.id === wanted)?.id ?? (deps.listings.length === 1 ? deps.listings[0].id : "");
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Rates", href: "/st/rates" }, { title: "New" }]} />
      <PageHeader back={{ href: "/st/rates", label: "Rates" }} title="New rate plan" description="A nightly price and stay rules for one listing. Add seasons after saving." />
      <PageBody className="max-w-3xl">
        <RatePlanForm planId={null} listings={deps.listings} policies={deps.policies} initial={{ listingId, name: "Standard", baseNightly: "", minStay: "", maxStay: "", weeklyDiscount: "", monthlyDiscount: "", cancellationPolicyId: "", isDefault: false }} />
      </PageBody>
    </>
  );
}
