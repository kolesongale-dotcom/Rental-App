import type { Metadata } from "next";
import Link from "next/link";
import { CircleDollarSign } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { addDays } from "@/lib/dates";
import { centsToInput } from "@/lib/money";
import { NoAccess } from "@/components/shell/no-access";
import { takesStays } from "@/components/lt/lease-format";
import { Callout, DetailGrid, Section } from "@/components/st/ui";
import { PriceCheck } from "@/components/st/listing-widgets";
import { PriceRanges, PriceSettingsForm } from "@/components/st/price-widgets";
import { getPrices } from "@/server/st/prices";
import { UnitFrame, loadUnitFrame } from "../frame";

export const metadata: Metadata = { title: "Prices" };

/** Date-range prices, fallbacks and the changeover rule for one unit (D-085 step 2). */
export default async function UnitPricesPage({ params }: { params: Promise<{ id: string; unitId: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "rates.view")) return <NoAccess />;
  const { id, unitId } = await params;
  const data = await loadUnitFrame(ctx, id, unitId);
  if (!takesStays(data.unit.kind)) return <NoAccess />;
  const p = await getPrices(ctx, unitId);
  const manage = can(ctx, "rates.manage");
  const l = p.listing;
  return (
    <UnitFrame ctx={ctx} data={data} active="prices">
      {!l ? (
        <Callout title="Set up the booking page first">
          Fill in this unit&apos;s{" "}
          <Link href={`/lt/properties/${id}/units/${unitId}/booking`} className="font-medium underline underline-offset-4">
            Booking Site
          </Link>{" "}
          tab and save it. Then you can set prices here.
        </Callout>
      ) : (
        <DetailGrid
          main={
            <PriceRanges
              unitId={unitId}
              canManage={manage}
              ranges={p.ranges}
              defaultDays={{ inDay: l.checkInWeekday == null ? "" : String(l.checkInWeekday), outDay: l.checkOutWeekday == null ? "" : String(l.checkOutWeekday) }}
            />
          }
          aside={
            <>
              <PriceSettingsForm
                unitId={unitId}
                canManage={manage}
                initial={{
                  nightly: l.baseNightlyCents ? centsToInput(l.baseNightlyCents) : "",
                  monthly: l.monthlyCents ? centsToInput(l.monthlyCents) : "",
                  changeoverOn: l.changeoverOn,
                  checkInWeekday: l.checkInWeekday == null ? "" : String(l.checkInWeekday),
                  checkOutWeekday: l.checkOutWeekday == null ? "" : String(l.checkOutWeekday),
                  changeoverFrom: l.changeoverFrom ?? "",
                  changeoverTo: l.changeoverTo ?? "",
                }}
              />
              <Section title="Check a price" icon={CircleDollarSign} description="What guests would see for these dates, with fees and taxes." flush>
                <PriceCheck listingId={l.id} defaultIn={addDays(p.today, 14)} defaultOut={addDays(p.today, 21)} />
              </Section>
            </>
          }
        />
      )}
    </UnitFrame>
  );
}
