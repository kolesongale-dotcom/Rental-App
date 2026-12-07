import type { Metadata } from "next";
import Link from "next/link";
import { Home } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { reservationFormDeps } from "@/server/st/reservations";
import { Button } from "@/components/ui/button";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { EmptyState, PageBody, PageHeader, Section } from "@/components/st/ui";
import { NewReservationForm } from "@/components/st/reservation-widgets";

export const metadata: Metadata = { title: "New reservation" };

export default async function NewReservationPage({ searchParams }: { searchParams: Promise<{ listing?: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "reservations.manage")) return <NoAccess />;
  const deps = await reservationFormDeps(ctx);
  const wanted = (await searchParams).listing;
  const initial = deps.listings.find((l) => l.id === wanted)?.id ?? (deps.listings.length === 1 ? deps.listings[0].id : "");
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Reservations", href: "/st/reservations" }, { title: "New" }]} />
      <PageHeader back={{ href: "/st/reservations", label: "Reservations" }} title="New reservation" description="For a booking by phone, email or in person. It's confirmed right away and priced with today's rates." />
      <PageBody>
        {deps.listings.length ? (
          <NewReservationForm listings={deps.listings} today={deps.today} initialListing={initial} />
        ) : (
          <Section>
            <EmptyState icon={Home} title="No listings to book" description="Create a listing for a short-term unit first." action={<Button asChild size="sm" variant="outline"><Link href="/st/listings">Listings</Link></Button>} />
          </Section>
        )}
      </PageBody>
    </>
  );
}
