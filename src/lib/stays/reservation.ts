import { addDays, type ISODate } from "@/lib/dates";
/**
 * Reservation rules shared by pages and services (pure). Adapted from Openfront Rental's
 * reservation lifecycle (MIT), without online payments: money moves only when staff
 * record a payment (D-020).
 */

export type ReservationStatusValue = "pending" | "confirmed" | "in_stay" | "completed" | "cancelled" | "declined" | "no_show";
export type ReservationOp = "approve" | "decline" | "check_in" | "check_out" | "no_show" | "cancel";

export const RESERVATION_STATUS_LABELS: Record<ReservationStatusValue, string> = {
  pending: "Request",
  confirmed: "Confirmed",
  in_stay: "Checked in",
  completed: "Checked out",
  cancelled: "Cancelled",
  declined: "Declined",
  no_show: "No-show",
};

export const PAYMENT_STATE_LABELS = { unpaid: "Unpaid", partial: "Part paid", paid: "Paid" } as const;

export const OP_LABELS: Record<ReservationOp, string> = {
  approve: "Accept Request",
  decline: "Decline",
  check_in: "Check In",
  check_out: "Check Out",
  no_show: "Mark No-Show",
  cancel: "Cancel Reservation",
};

/** Holds nights on the calendar. */
export const isActiveStatus = (s: ReservationStatusValue) => s === "pending" || s === "confirmed" || s === "in_stay";

/** Which actions make sense now. Dates are company-local ISO dates. */
export function allowedOps(r: { status: ReservationStatusValue; checkIn: string; checkOut: string }, today: string): ReservationOp[] {
  switch (r.status) {
    case "pending":
      return ["approve", "decline"];
    case "confirmed":
      return [...(today >= r.checkIn && today < r.checkOut ? (["check_in"] as const) : []), ...(today >= r.checkIn ? (["no_show"] as const) : []), "cancel"];
    case "in_stay":
      return ["check_out"];
    default:
      return [];
  }
}

/** Why a stay needs a look: a request waiting, payment past due, or a guest not checked in after arrival day. */
export function attentionReasons(
  r: { status: ReservationStatusValue; checkIn: string; checkOut: string; paymentState: "unpaid" | "partial" | "paid"; paymentDueAt: Date | null; totalCents: number; agreement?: string | null; deposit?: string | null },
  today: string,
  now = new Date(),
) {
  const soon = addDays(today as ISODate, 2);
  const out: string[] = [];
  if (r.status === "pending") out.push("Request waiting for an answer");
  if ((r.status === "confirmed" || r.status === "in_stay" || r.status === "completed") && r.paymentState !== "paid" && r.totalCents > 0 && r.paymentDueAt && r.paymentDueAt < now) out.push("Payment past due");
  if (r.status === "confirmed" && today > r.checkIn) out.push("Not checked in");
  if (r.status === "in_stay" && today > r.checkOut) out.push("Not checked out");
  const live = r.status === "confirmed" || r.status === "in_stay";
  if (live && r.agreement === "pending" && r.checkIn <= soon) out.push("Agreement not signed");
  if (live && r.deposit === "expected" && r.checkIn <= soon) out.push("Deposit not received");
  if ((r.status === "completed" || r.status === "cancelled" || r.status === "no_show") && r.deposit === "received") out.push("Deposit to return");
  return out;
}

export const guestCountText = (r: { adults: number; children: number; pets: number }) => {
  const g = r.adults + r.children;
  return `${g} guest${g === 1 ? "" : "s"}${r.pets ? ` · ${r.pets} pet${r.pets === 1 ? "" : "s"}` : ""}`;
};
