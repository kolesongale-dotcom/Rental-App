import "server-only";
import { authorize, can } from "@/lib/permissions/authorize";
import type { StaffContext } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import { addDays, fromDb, toDb } from "@/lib/dates";
import { attentionReasons, type ReservationStatusValue } from "@/lib/stays/reservation";
import { companyToday } from "../company";
import { openTasks } from "./tasks";

/**
 * Short-term "Today" (D-069): who arrives and leaves today, who is in house, the
 * next arrivals, tasks due by today, stays that need attention, and money owed.
 * Everything is limited to the properties the user can see (and the switcher's pick).
 */
export async function stToday(ctx: StaffContext, propertyId: string | null) {
  authorize(ctx, "reservations.view", { propertyId });
  const today = await companyToday(ctx.companyId);
  const prop = propertyId ? { propertyId } : {};
  const sdb = scopedDb(ctx);
  const rows = await sdb.reservation.findMany({
    where: {
      ...prop,
      OR: [
        { status: { in: ["pending", "confirmed", "in_stay"] } },
        // Closed stays that may still hold a deposit to return.
        { status: { in: ["completed", "cancelled", "no_show"] }, deposit: { status: "received" } },
      ],
    },
    orderBy: [{ checkIn: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      confirmationCode: true,
      status: true,
      checkIn: true,
      checkOut: true,
      nights: true,
      adults: true,
      children: true,
      totalCents: true,
      paidCents: true,
      paymentState: true,
      paymentDueAt: true,
      guest: { select: { firstName: true, lastName: true } },
      listing: { select: { title: true, checkInTime: true, checkOutTime: true } },
      property: { select: { name: true } },
      agreements: { where: { status: { not: "void" } }, select: { status: true }, take: 1 },
      deposit: { select: { status: true } },
    },
  });
  const stays = rows.map((r) => {
    const status = r.status as ReservationStatusValue;
    const checkIn = fromDb(r.checkIn);
    const checkOut = fromDb(r.checkOut);
    return {
      id: r.id,
      code: r.confirmationCode,
      status,
      checkIn,
      checkOut,
      nights: r.nights,
      guests: r.adults + r.children,
      guest: `${r.guest.firstName} ${r.guest.lastName}`,
      listing: r.listing.title,
      checkInTime: r.listing.checkInTime,
      checkOutTime: r.listing.checkOutTime,
      property: r.property.name,
      balanceCents: r.totalCents - r.paidCents,
      paymentDueAt: r.paymentDueAt,
      agreement: r.agreements[0]?.status ?? null,
      attention: attentionReasons(
        { status, checkIn, checkOut, paymentState: r.paymentState, paymentDueAt: r.paymentDueAt, totalCents: r.totalCents, agreement: r.agreements[0]?.status, deposit: r.deposit?.status },
        today,
      ),
    };
  });
  const live = stays.filter((s) => s.status === "confirmed" || s.status === "in_stay");
  const soonEnd = addDays(today, 7);
  const tasks = can(ctx, "tasks.view") ? await openTasks(ctx, { propertyId: propertyId ?? undefined, until: today }) : null;
  const owed = live.filter((s) => s.balanceCents > 0);

  return {
    today,
    arrivals: live.filter((s) => s.status === "confirmed" && s.checkIn === today),
    departures: live.filter((s) => s.checkOut === today),
    inHouse: stays.filter((s) => s.status === "in_stay"),
    upcoming: live.filter((s) => s.status === "confirmed" && s.checkIn > today && s.checkIn <= soonEnd).slice(0, 8),
    requests: stays.filter((s) => s.status === "pending").length,
    attention: stays.filter((s) => s.attention.length > 0).slice(0, 8),
    attentionCount: stays.filter((s) => s.attention.length > 0).length,
    tasks,
    owed: can(ctx, "st.payments.view") ? { cents: owed.reduce((n, s) => n + s.balanceCents, 0), count: owed.length, overdue: owed.filter((s) => s.paymentDueAt && s.paymentDueAt < toDb(today)).length } : null,
  };
}
export type StToday = Awaited<ReturnType<typeof stToday>>;
