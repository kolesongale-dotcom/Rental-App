import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink, Images, Receipt } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { centsToInput } from "@/lib/money";
import { NoAccess } from "@/components/shell/no-access";
import { takesStays } from "@/components/lt/lease-format";
import { Section } from "@/components/st/ui";
import { BookingPageForm } from "@/components/st/booking-page-form";
import { BookingVisibility, PhotoManager } from "@/components/st/booking-page-widgets";
import { ChargesPanel } from "@/components/st/listing-widgets";
import { getBookingPage } from "@/server/st/listings";
import { UnitFrame, loadUnitFrame } from "../frame";

export const metadata: Metadata = { title: "Booking site" };

/** Everything guests see about this unit (D-085). */
export default async function UnitBookingPage({ params }: { params: Promise<{ id: string; unitId: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "listings.view")) return <NoAccess />;
  const { id, unitId } = await params;
  const data = await loadUnitFrame(ctx, id, unitId);
  if (!takesStays(data.unit.kind)) return <NoAccess />;
  const page = await getBookingPage(ctx, unitId);
  const l = page.listing;
  const manage = can(ctx, "listings.manage");
  const live = l?.status === "published";
  return (
    <UnitFrame ctx={ctx} data={data} active="booking">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 shadow-xs">
          {manage ? <BookingVisibility unitId={unitId} visible={live} saved={!!l} /> : <span className="text-sm">{live ? "On the booking site" : "Not on the booking site"}</span>}
          {l && live && (
            <Link href={`/stay/${l.slug}`} target="_blank" className="tap inline-flex items-center gap-1.5 text-sm font-medium underline underline-offset-4">
              View guest page <ExternalLink className="size-3.5" aria-hidden />
            </Link>
          )}
        </div>

        <Section title="Photos" icon={Images} count={l?.photos.length ?? 0}>
          {l ? (
            <PhotoManager unitId={unitId} canManage={manage} photos={l.photos.map((p) => ({ id: p.id, name: p.file.originalName }))} />
          ) : (
            <p className="text-sm text-muted-foreground">Save the booking page below first, then add photos.</p>
          )}
        </Section>

        <BookingPageForm
          unitId={unitId}
          canManage={manage}
          live={live}
          policies={page.policies}
          initial={{
            subtitle: l?.subtitle ?? "",
            description: l?.description ?? "",
            bedrooms: page.bedrooms,
            amenities: l?.amenities ?? [],
            activities: l?.activities ?? [],
            features: l?.features ?? [],
            houseRules: (l?.houseRules ?? ["No smoking", "No parties or events"]).join("\n"),
            additionalInfo: l?.additionalInfo ?? "",
            petsAllowed: l?.petsAllowed ?? false,
            checkInTime: l?.checkInTime ?? "15:00",
            checkOutTime: l?.checkOutTime ?? "10:00",
            securityDeposit: l?.securityDepositCents ? centsToInput(l.securityDepositCents) : "",
            petDeposit: l?.petDepositCents != null ? centsToInput(l.petDepositCents) : "",
            shortStayDeposit: l?.shortStayDepositCents != null ? centsToInput(l.shortStayDepositCents) : "",
            cancellationPolicyId: l?.cancellationPolicyId ?? "",
            contactName: l?.contactName ?? "",
            contactEmail: l?.contactEmail ?? "",
            contactPhone: l?.contactPhone ?? "",
          }}
        />

        {l && (
          <Section title="Cleaning and other fees" icon={Receipt} description="Added to the price guests see." flush>
            <ChargesPanel listingId={l.id} fees={l.fees} taxes={l.taxRules} canManage={can(ctx, "rates.manage")} />
          </Section>
        )}
      </div>
    </UnitFrame>
  );
}
