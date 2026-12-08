/**
 * Unpaid short-term holds (D-074): the release time is fixed at booking (or acceptance); a
 * confirmed stay with nothing paid by then is cancelled, its nights reopen and the guest is told.
 * Partly paid stays and listings with the setting off are left to staff.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addDays, todayIn } from "@/lib/dates";
import type { StaffContext } from "@/lib/permissions/context";
import { memoryOutbox } from "@/lib/mail";
import { requestQuote, reserve } from "@/server/stay/site";
import { RELEASE_REASON, runStayJobs } from "@/server/st/booking";
import { changeReservation, keepReservationHold, recordStayPayment } from "@/server/st/reservations";
import { ValidationError } from "@/server/errors";
import { buildWorld, signIn } from "../support/fixtures";

let w: Awaited<ReturnType<typeof buildWorld>>;
let owner: StaffContext;
const today = todayIn("America/New_York");
let ipN = 0;
const ip = () => `10.7.0.${++ipN % 250}`;
const DAY = 86_400_000;

async function listing(slug: string, extra: Record<string, unknown> = {}) {
  const u = await db.unit.create({ data: { propertyId: w.propA.id, name: slug, slug, kind: "short_term", capacity: 4 } });
  await db.listing.create({ data: { companyId: w.company.id, propertyId: w.propA.id, unitId: u.id, title: slug, slug, status: "published", bookingMode: "instant", minStay: 1, advanceNoticeHours: 0, baseNightlyCents: 10_000, ...extra } });
}
async function book(slug: string, offset: number, email: string) {
  const { token } = await requestQuote(slug, { checkIn: addDays(today, offset), checkOut: addDays(today, offset + 2), adults: 2 }, ip());
  return reserve(token, { firstName: "Una", lastName: "Paid", email, acceptTerms: true }, ip());
}

beforeAll(async () => {
  w = await buildWorld();
  ({ ctx: owner } = await signIn(w.owner.id));
  await listing("release-on");
  await listing("release-off", { releaseUnpaidDays: null });
  await listing("release-request", { bookingMode: "request", releaseUnpaidDays: 3, paymentDueHours: 240 });
});

describe("release time", () => {
  it("is set at booking from the listing, and the confirmation says so", async () => {
    const r = await book("release-on", 30, "una@example.com");
    const s = await db.reservation.findUniqueOrThrow({ where: { id: r.id } });
    expect(s.releaseUnpaidAt!.getTime() - s.paymentDueAt!.getTime()).toBe(2 * DAY);
    const mail = memoryOutbox.findLast((m) => m.to === "una@example.com");
    expect(mail?.text).toMatch(/If no payment is received by .+, the booking will be cancelled and the dates released/);
    const off = await book("release-off", 30, "off@example.com");
    expect((await db.reservation.findUniqueOrThrow({ where: { id: off.id } })).releaseUnpaidAt).toBeNull();
  });

  it("a request gets fresh payment terms when it's accepted", async () => {
    const r = await book("release-request", 30, "req@example.com");
    await db.reservation.update({ where: { id: r.id }, data: { paymentDueAt: new Date(Date.now() - 10 * DAY), releaseUnpaidAt: new Date(Date.now() - 9 * DAY) } });
    const before = Date.now();
    await changeReservation(owner, r.id, { op: "approve" });
    const s = await db.reservation.findUniqueOrThrow({ where: { id: r.id } });
    expect(s.paymentDueAt!.getTime()).toBeGreaterThanOrEqual(before + 240 * 3_600_000 - 5_000);
    expect(s.releaseUnpaidAt!.getTime() - s.paymentDueAt!.getTime()).toBe(3 * DAY);
  });
});

describe("the job", () => {
  it("releases an unpaid stay after its release time and reopens the nights", async () => {
    const r = await db.reservation.findFirstOrThrow({ where: { listing: { slug: "release-on" } } });
    // Not yet.
    expect((await runStayJobs(new Date(r.releaseUnpaidAt!.getTime() - 60_000))).holdsReleased).toBe(0);
    expect((await runStayJobs(new Date(r.releaseUnpaidAt!.getTime() + 60_000))).holdsReleased).toBe(1);
    const s = await db.reservation.findUniqueOrThrow({ where: { id: r.id }, include: { agreements: true } });
    expect(s).toMatchObject({ status: "cancelled", cancelReason: RELEASE_REASON, cancelledById: null });
    expect(s.agreements.every((a) => a.status === "void")).toBe(true);
    expect(await db.calendarBlock.count({ where: { reservationId: r.id, status: "active" } })).toBe(0);
    expect(memoryOutbox.findLast((m) => m.to === "una@example.com")?.subject).toMatch(/^Cancelled/);
    // The same nights can be booked again.
    const again = await book("release-on", 30, "next@example.com");
    expect(again.status).toBe("confirmed");
    // Running again never touches it twice.
    await runStayJobs(new Date(r.releaseUnpaidAt!.getTime() + 120_000));
    expect(await db.auditLog.count({ where: { action: "reservation.release_unpaid", targetId: r.id } })).toBe(1);
  });

  it("leaves a partly paid stay, and a listing with release off, to staff", async () => {
    const paid = await book("release-on", 60, "part@example.com");
    await recordStayPayment(owner, paid.id, { amount: "50", receivedOn: today, method: "zelle" });
    const later = new Date(Date.now() + 30 * DAY);
    await runStayJobs(later);
    expect((await db.reservation.findUniqueOrThrow({ where: { id: paid.id } })).status).toBe("confirmed");
    const off = await db.reservation.findFirstOrThrow({ where: { listing: { slug: "release-off" } } });
    expect(off.status).toBe("confirmed");
  });
});

describe("keeping the hold (D-083)", () => {
  it("clears the release time, and the job no longer cancels the stay", async () => {
    const r = await book("release-on", 90, "keep@example.com");
    const before = await db.reservation.findUniqueOrThrow({ where: { id: r.id } });
    expect(before.releaseUnpaidAt).not.toBeNull();
    await keepReservationHold(owner, r.id);
    const s = await db.reservation.findUniqueOrThrow({ where: { id: r.id } });
    expect(s.releaseUnpaidAt).toBeNull();
    expect(s.paymentDueAt).toEqual(before.paymentDueAt);
    await runStayJobs(new Date(before.releaseUnpaidAt!.getTime() + 30 * DAY));
    expect((await db.reservation.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("confirmed");
    expect(await db.calendarBlock.count({ where: { reservationId: r.id, status: "active" } })).toBe(1);
  });

  it("writes an audit row", async () => {
    const r = await db.reservation.findFirstOrThrow({ where: { guest: { email: "keep@example.com" } } });
    const row = await db.auditLog.findFirstOrThrow({ where: { action: "reservation.keep_hold", targetId: r.id } });
    expect(row).toMatchObject({ actorId: w.owner.id, companyId: w.company.id, propertyId: w.propA.id });
  });

  it("is refused once the release time is already cleared", async () => {
    const r = await db.reservation.findFirstOrThrow({ where: { guest: { email: "keep@example.com" } } });
    const again = keepReservationHold(owner, r.id);
    await expect(again).rejects.toBeInstanceOf(ValidationError);
    await expect(again).rejects.toThrow(/isn't set to be released/);
    const off = await db.reservation.findFirstOrThrow({ where: { listing: { slug: "release-off" } } });
    await expect(keepReservationHold(owner, off.id)).rejects.toThrow(/isn't set to be released/);
  });

  it("is refused on a stay that isn't confirmed", async () => {
    const r = await book("release-on", 120, "gone@example.com");
    await changeReservation(owner, r.id, { op: "cancel", reason: "Guest changed plans." });
    const cancelled = keepReservationHold(owner, r.id);
    await expect(cancelled).rejects.toBeInstanceOf(ValidationError);
    await expect(cancelled).rejects.toThrow(/Only a confirmed stay/);
    expect((await db.reservation.findUniqueOrThrow({ where: { id: r.id } })).releaseUnpaidAt).not.toBeNull();
    expect(await db.auditLog.count({ where: { action: "reservation.keep_hold", targetId: r.id } })).toBe(0);
  });
});
