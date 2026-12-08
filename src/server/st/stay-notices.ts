import "server-only";
import { db } from "@/lib/db";
import { formatRange, fromDb } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { notifyStaff } from "../notify-staff";

/** D-084: tell staff a stay was cancelled (everyone but whoever did it). */
export async function notifyCancelled(reservationId: string, why: string, exceptUserId: string | null) {
  const r = await db.reservation.findUnique({
    where: { id: reservationId },
    select: { companyId: true, propertyId: true, confirmationCode: true, checkIn: true, checkOut: true, paidCents: true, guest: { select: { firstName: true, lastName: true } }, listing: { select: { title: true } } },
  });
  if (!r) return;
  const range = formatRange(fromDb(r.checkIn), fromDb(r.checkOut));
  await notifyStaff({
    companyId: r.companyId,
    propertyId: r.propertyId,
    kind: "booking_cancelled",
    subject: `Cancelled: ${r.listing.title}, ${range}`,
    lines: [`${r.guest.firstName} ${r.guest.lastName}'s stay ${r.confirmationCode} (${range}) was cancelled and the nights are open again.`, why, ...(r.paidCents > 0 ? [`${formatCents(r.paidCents)} was paid; refund it under your policy.`] : [])],
    path: `/st/reservations/${reservationId}`,
    action: "Open the reservation",
    dedupeKey: `booking_cancelled:${reservationId}`,
    exceptUserId,
  });
}
