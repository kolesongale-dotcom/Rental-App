import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { NotFoundError } from "@/lib/permissions/context";
import { centsToInput } from "@/lib/money";
import { getListing, listingFormDeps } from "@/server/st/listings";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { Callout, PageBody, PageHeader } from "@/components/st/ui";
import { ListingForm } from "@/components/st/listing-form";

export const metadata: Metadata = { title: "Edit listing" };

export default async function EditListingPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "listings.manage")) return <NoAccess />;
  const { id } = await params;
  const [l, deps] = await Promise.all([
    getListing(ctx, id).catch((e) => {
      if (e instanceof NotFoundError) notFound();
      throw e;
    }),
    listingFormDeps(ctx),
  ]);
  const r = l.raw;
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Listings", href: "/st/listings" }, { title: l.title, href: `/st/listings/${l.id}` }, { title: "Edit" }]} />
      <PageHeader back={{ href: `/st/listings/${l.id}`, label: l.title }} title={`Edit ${l.title}`} />
      <PageBody className="max-w-4xl">
        {l.status === "archived" ? (
          <Callout title="Archived listing">It&apos;s kept as history and can&apos;t be changed.</Callout>
        ) : (
          <ListingForm
            listingId={l.id}
            live={l.status === "published"}
            units={[{ id: l.unit.id, label: `${l.property.name} · ${l.unit.name}`, taken: false }, ...deps.units.filter((u) => u.id !== l.unit.id)]}
            policies={deps.policies}
            initial={{
              unitId: l.unit.id,
              title: l.title,
              slug: l.slug,
              subtitle: r.subtitle ?? "",
              description: r.description ?? "",
              bookingMode: l.bookingMode,
              baseNightly: r.baseNightlyCents ? centsToInput(r.baseNightlyCents) : "",
              securityDeposit: r.securityDepositCents ? centsToInput(r.securityDepositCents) : "",
              minStay: String(r.minStay),
              maxStay: r.maxStay ? String(r.maxStay) : "",
              advanceNoticeHours: String(r.advanceNoticeHours),
              bookingWindowDays: String(r.bookingWindowDays),
              checkInTime: r.checkInTime,
              checkOutTime: r.checkOutTime,
              houseRules: r.houseRules.join("\n"),
              amenities: r.amenities.join("\n"),
              paymentLinkUrl: r.paymentLinkUrl ?? "",
              paymentDueHours: String(r.paymentDueHours),
              releaseUnpaidDays: r.releaseUnpaidDays == null ? "" : String(r.releaseUnpaidDays),
              cancellationPolicyId: r.cancellationPolicyId ?? "",
            }}
          />
        )}
      </PageBody>
    </>
  );
}
