import "server-only";
import type { Prisma, UnitKind } from "@/generated/prisma/client";
import type { ISODate } from "@/lib/dates";
import { ValidationError } from "../errors";
import { holdNights, moveNights, NightsTakenError } from "../st/calendar";
import { isOverlapError } from "../st/common";

/**
 * Leases on a unit that also takes short stays (kind "both", D-081) occupy the short-term
 * calendar: each active lease owns a CalendarBlock (reason "lease") over [startDate, endDate).
 * The exclusion constraint on CalendarBlock then makes a lease and a stay overlapping
 * impossible, from either side. A guest may check in on the day a lease ends (no turnover gap).
 * Plain long-term units get no blocks: there is no short-term side to protect.
 */

type Tx = Prisma.TransactionClient;

export const DUAL_MODE_TERMS = "A lease on a unit that also takes short stays needs a fixed end date and cannot continue month-to-month.";

export const holdsNights = (kind: UnitKind) => kind === "both";

/** A lease on a "both" unit must end, or the unit could never return to nightly bookings. */
export function checkDualModeTerms(kind: UnitKind, t: { startDate: ISODate; endDate: ISODate | null; continuesMonthToMonth: boolean }) {
  if (!holdsNights(kind)) return;
  if (!t.endDate) throw new ValidationError(DUAL_MODE_TERMS, "endDate");
  if (t.continuesMonthToMonth) throw new ValidationError(DUAL_MODE_TERMS, "continuesMonthToMonth");
  if (t.endDate <= t.startDate) throw new ValidationError("The end date must be after the start date.", "endDate");
}

type LeaseNights = { id: string; companyId: string; propertyId: string; unitId: string; startDate: ISODate; endDate: ISODate };

/** Write the lease's block (inside the lease's transaction). Throws NightsTakenError naming any clash. */
export async function holdLeaseNights(tx: Tx, l: LeaseNights, createdById: string | null, field = "startDate") {
  const listing = await tx.listing.findFirst({ where: { unitId: l.unitId, deletedAt: null, status: { not: "archived" } }, select: { id: true } });
  return holdNights(
    tx,
    { companyId: l.companyId, propertyId: l.propertyId, unitId: l.unitId, listingId: listing?.id ?? null, startDate: l.startDate, endDate: l.endDate, reason: "lease", leaseId: l.id, createdById },
    field,
  );
}

/** Move the lease's block to new dates (e.g. the end date changed); writes one if it has none. */
export async function moveLeaseNights(tx: Tx, l: LeaseNights, userId: string | null) {
  const block = await tx.calendarBlock.findFirst({ where: { leaseId: l.id, status: "active" }, select: { id: true, unitId: true } });
  if (!block) return holdLeaseNights(tx, l, userId, "endDate");
  await moveNights(tx, block, l.startDate, l.endDate, "endDate");
  return block;
}

/** Free the lease's nights (move-out, termination, or the unit stops taking short stays). */
export async function releaseLeaseNights(tx: Tx, leaseId: string, userId: string | null) {
  const { count } = await tx.calendarBlock.updateMany({ where: { leaseId, status: "active" }, data: { status: "released", releasedAt: new Date(), releasedById: userId } });
  return count;
}

/** The booking path's handling of a lost race on the exclusion constraint (see createReservation), for lease writes. */
export function rethrowOverlap(e: unknown): never {
  if (isOverlapError(e) && !(e instanceof NightsTakenError)) throw new NightsTakenError();
  throw e;
}
