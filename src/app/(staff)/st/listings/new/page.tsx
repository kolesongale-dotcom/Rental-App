import type { Metadata } from "next";
import Link from "next/link";
import { Home } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { listingFormDeps } from "@/server/st/listings";
import { Button } from "@/components/ui/button";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { EmptyState, PageBody, PageHeader, Section } from "@/components/st/ui";
import { EMPTY_LISTING, ListingForm } from "@/components/st/listing-form";

export const metadata: Metadata = { title: "New listing" };

export default async function NewListingPage({ searchParams }: { searchParams: Promise<{ unit?: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "listings.manage")) return <NoAccess />;
  const deps = await listingFormDeps(ctx);
  const free = deps.units.filter((u) => !u.taken);
  const wanted = (await searchParams).unit;
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Listings", href: "/st/listings" }, { title: "New" }]} />
      <PageHeader back={{ href: "/st/listings", label: "Listings" }} title="New listing" description="Start with the basics. It stays a draft until you publish it." />
      <PageBody className="max-w-4xl">
        {free.length ? (
          <ListingForm listingId={null} initial={{ ...EMPTY_LISTING, unitId: free.find((u) => u.id === wanted)?.id ?? (free.length === 1 ? free[0].id : "") }} units={deps.units} policies={deps.policies} />
        ) : deps.units.length === 0 ? (
          <Section>
            <EmptyState
              icon={Home}
              title="No short-term units yet"
              description="A listing belongs to a short-term unit. Add one to a property (choose Short-term as its type), then come back here."
              action={
                <Button asChild size="sm" variant="outline">
                  <Link href="/lt/properties">Go to Properties</Link>
                </Button>
              }
            />
          </Section>
        ) : (
          <Section>
            <EmptyState
              icon={Home}
              title="Every short-term unit has a listing"
              description="Each unit has one current listing. Archive a listing to start a new one on its unit."
              action={
                <Button asChild size="sm" variant="outline">
                  <Link href="/st/listings">Back to listings</Link>
                </Button>
              }
            />
          </Section>
        )}
      </PageBody>
    </>
  );
}
