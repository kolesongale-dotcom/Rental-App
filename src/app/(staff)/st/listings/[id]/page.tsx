import { notFound, redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { NotFoundError } from "@/lib/permissions/context";
import { listingUnitHref } from "@/server/st/listings";
import { NoAccess } from "@/components/shell/no-access";

/** Listings live on the unit now (D-085); old links land on its Booking Site tab. */
export default async function ListingRedirect({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "listings.view")) return <NoAccess />;
  const { id } = await params;
  const href = await listingUnitHref(ctx, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  redirect(href);
}
