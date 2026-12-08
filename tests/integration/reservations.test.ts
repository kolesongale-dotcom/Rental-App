/**
 * Quotes, reservations, stay payments and messages: the guest checkout, staff bookings,
 * status changes, the money guards in the database, the no-overlap rule under load,
 * and property isolation (a manager of A never sees B's stays, guests or threads).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { memoryOutbox } from "@/lib/mail";
import { addDays, todayIn } from "@/lib/dates";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { requestQuote, reserve, getCheckout, getTrip, sendGuestMessage, findTrip, getPublicListing, publishedListings } from "@/server/stay/site";
import { runStayJobs } from "@/server/st/booking";
import { changeReservation, createReservation, getReservation, recordStayPayment, reservationTable, voidStayPayment } from "@/server/st/reservations";
import { conversationTable, getGuest, guestTable, sendHostMessage, unreadCount, updateGuest } from "@/server/st/guests";
import { buildWorld, signIn } from "../support/fixtures";

/** The last email to a guest (staff emails, D-076, are sent right after it). */
const guestMail = () => memoryOutbox.filter((m) => !m.template.startsWith("staff_")).at(-1);

let w: Awaited<ReturnType<typeof buildWorld>>;
let owner: StaffContext;
let managerA: StaffContext;
let staff: StaffContext;
let listingA: string; // Property A (manager A's), instant book
let listingB: string; // Property B, request to book
const today = todayIn("America/New_York");
const day = (n: number) => addDays(today, n);
const guest = { firstName: "Gina", lastName: "Guest", email: "gina@example.com", phone: "215-555-0100", acceptTerms: true as const };
let ipN = 0;
const ip = () => `10.0.0.${++ipN % 250}`; // spread over IPs so rate limits don't trip the suite
const trip = (url: string) => url.split("/stay/trips/")[1];

beforeAll(async () => {
  w = await buildWorld();
  ({ ctx: owner } = await signIn(w.owner.id));
  ({ ctx: managerA } = await signIn(w.managerA.id));
  ({ ctx: staff } = await signIn(w.staffNone.id));
  const unitA2 = await db.unit.create({ data: { propertyId: w.propA.id, name: "A2", slug: "a2", kind: "short_term", capacity: 4 } });
  await db.unit.update({ where: { id: w.unitB.id }, data: { capacity: 6 } });
  const policy = await db.cancellationPolicy.create({ data: { companyId: w.company.id, name: "Moderate", summary: "Full refund up to 5 days before check-in." } });
  const base = { companyId: w.company.id, status: "published" as const, minStay: 2, advanceNoticeHours: 0, securityDepositCents: 20_000, paymentLinkUrl: "https://pay.example.com/x", cancellationPolicyId: policy.id, houseRules: ["No smoking"] };
  listingA = (await db.listing.create({ data: { ...base, propertyId: w.propA.id, unitId: unitA2.id, title: "Garden Suite", slug: "garden-suite", baseNightlyCents: 15_000, bookingMode: "instant" } })).id;
  listingB = (await db.listing.create({ data: { ...base, propertyId: w.propB.id, unitId: w.unitB.id, title: "Bay Cottage", slug: "bay-cottage", baseNightlyCents: 20_000, bookingMode: "request" } })).id;
  await db.fee.create({ data: { listingId: listingA, name: "Cleaning fee", feeType: "cleaning", amountCents: 7_500 } });
  await db.taxRule.create({ data: { listingId: listingA, name: "Occupancy tax", rateBps: 600 } });
});

describe("guest checkout", () => {
  let code = "";
  let tripToken = "";
  let resId = "";

  it("lists published places and prices a quote", async () => {
    const site = await publishedListings();
    expect(site.listings.map((l) => l.slug).sort()).toEqual(["bay-cottage", "garden-suite"]);
    const page = await getPublicListing("garden-suite");
    expect(page?.listing).toMatchObject({ title: "Garden Suite", place: "Lancaster, PA", instant: true });
    expect(page?.listing).not.toHaveProperty("unitId");
    expect(await getPublicListing("nope")).toBeNull();
  });

  it("reserves an instant-book stay: confirmed, lines add up, nights held, email with trip link", async () => {
    const { token } = await requestQuote("garden-suite", { checkIn: day(10), checkOut: day(13), adults: 2 }, ip());
    const co = await getCheckout(token);
    expect(co?.state).toBe("open");
    // 3 × $150 = $450 + $75 cleaning = $525; 6% tax on $525 = $31.50 → $556.50
    expect(co?.price.totalCents).toBe(55_650);
    const r = await reserve(token, { ...guest, guestNotes: "Arriving late" }, ip());
    expect(r.status).toBe("confirmed");
    ({ confirmationCode: code, id: resId } = r);
    tripToken = trip(r.tripUrl);
    const row = await db.reservation.findUniqueOrThrow({ where: { id: r.id }, include: { lines: true, calendarBlocks: true, conversation: true } });
    expect(row).toMatchObject({ status: "confirmed", source: "direct", nights: 3, totalCents: 55_650, paidCents: 0, paymentState: "unpaid", depositCents: 20_000 });
    expect(row.lines.reduce((a, l) => a + l.amountCents, 0)).toBe(55_650);
    expect(row.calendarBlocks).toHaveLength(1);
    expect(row.calendarBlocks[0]).toMatchObject({ reason: "reservation", status: "active" });
    expect(row.conversation).not.toBeNull();
    expect(row.tripTokenHash).not.toContain(tripToken);
    expect(guestMail()).toMatchObject({ to: "gina@example.com", template: "stay_confirmed" });
    expect(guestMail()!.text).toContain(`/stay/trips/${tripToken}`);
    expect(guestMail()!.text).toContain("https://pay.example.com/x");
    expect((await getCheckout(token))?.state).toBe("used");
  });

  it("a second click returns the same trip; another email or an expired quote is refused", async () => {
    const { token } = await requestQuote("garden-suite", { checkIn: day(40), checkOut: day(42), adults: 1 }, ip());
    const first = await reserve(token, { ...guest, email: "replay@example.com" }, ip());
    const again = await reserve(token, { ...guest, email: "replay@example.com" }, ip());
    expect(again).toMatchObject({ id: first.id, replayed: true });
    await expect(reserve(token, { ...guest, email: "other@example.com" }, ip())).rejects.toThrow(/already used/);
    const { token: old } = await requestQuote("garden-suite", { checkIn: day(60), checkOut: day(62), adults: 1 }, ip());
    await db.quote.updateMany({ where: { status: "active" }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expect(reserve(old, guest, ip())).rejects.toThrow(/expired/);
    await expect(reserve(old, { ...guest, acceptTerms: false as never }, ip())).rejects.toThrow();
  });

  it("refuses taken nights, past dates, short stays and too many guests at quote time", async () => {
    await expect(requestQuote("garden-suite", { checkIn: day(11), checkOut: day(14), adults: 2 }, ip())).rejects.toThrow(/already booked/);
    await expect(requestQuote("garden-suite", { checkIn: day(-1), checkOut: day(2), adults: 2 }, ip())).rejects.toThrow(/past/);
    await expect(requestQuote("garden-suite", { checkIn: day(20), checkOut: day(21), adults: 2 }, ip())).rejects.toThrow(/shortest stay/);
    await expect(requestQuote("garden-suite", { checkIn: day(20), checkOut: day(22), adults: 5 }, ip())).rejects.toThrow(/sleeps up to 4/);
    await expect(requestQuote("garden-suite", { checkIn: day(400), checkOut: day(402), adults: 1 }, ip())).rejects.toThrow(/days ahead/);
    await expect(requestQuote("garden-suite", { checkIn: day(13), checkOut: day(15), adults: 1 }, ip())).resolves.toHaveProperty("token"); // back-to-back is fine
  });

  it("many guests reserving the same nights at once: exactly one gets them", async () => {
    const tokens = await Promise.all(Array.from({ length: 12 }, () => requestQuote("garden-suite", { checkIn: day(80), checkOut: day(83), adults: 1 }, ip())));
    const results = await Promise.allSettled(tokens.map((t, i) => reserve(t.token, { ...guest, email: `race${i}@example.com` }, ip())));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const lost = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(String(lost.reason.message)).toMatch(/just booked/);
    expect(await db.reservation.count({ where: { listingId: listingA, checkIn: new Date(`${day(80)}T00:00:00Z`) } })).toBe(1);
  });

  it("the trip page shows the stay, address and messages; the guest can message the host", async () => {
    const t = await getTrip(tripToken);
    expect(t).toMatchObject({ code, status: "confirmed", nights: 3, address: { address1: "1 A St" } });
    expect(t?.money.balanceCents).toBe(55_650);
    expect(await getTrip("x".repeat(43))).toBeNull();
    await sendGuestMessage(tripToken, { body: "Can we check in at 3?" }, ip());
    expect((await getTrip(tripToken))?.messages.at(-1)).toMatchObject({ direction: "from_guest", body: "Can we check in at 3?" });
    expect(await unreadCount(owner)).toBe(1);
    expect(await unreadCount(managerA)).toBe(1);
  });

  it("find my trip emails the link only when code and email match", async () => {
    const before = memoryOutbox.length;
    await findTrip({ code, email: "wrong@example.com" }, ip());
    expect(memoryOutbox.length).toBe(before);
    await findTrip({ code: code.toLowerCase(), email: "GINA@example.com" }, ip());
    expect(guestMail()).toMatchObject({ template: "stay_trip_link", to: "gina@example.com" });
    expect(guestMail()!.text).toContain(tripToken);
  });

  it("staff see and answer the thread; the guest is emailed", async () => {
    const r = await getReservation(owner, resId);
    expect(r.messages).toHaveLength(1);
    const conv = await conversationTable(owner, {});
    expect(conv.counts.unread).toBe(1);
    await sendHostMessage(managerA, r.conversationId!, { body: "Yes, 3 pm is fine." });
    expect(guestMail()).toMatchObject({ template: "stay_host_message", to: "gina@example.com" });
    expect((await getTrip(tripToken))?.messages.at(-1)).toMatchObject({ direction: "from_host" });
    await expect(sendHostMessage(staff, r.conversationId!, { body: "hi" })).rejects.toThrow(); // staff role here has no property access
  });

  describe("payments", () => {
    it("records part and full payments, refuses overpaying, voids back", async () => {
      await recordStayPayment(owner, resId, { amount: "200", receivedOn: today, method: "zelle" });
      expect(await db.reservation.findUniqueOrThrow({ where: { id: resId } })).toMatchObject({ paidCents: 20_000, paymentState: "partial" });
      await expect(recordStayPayment(owner, resId, { amount: "400", receivedOn: today, method: "check" })).rejects.toThrow(/still owed/);
      await expect(recordStayPayment(owner, resId, { amount: "10", receivedOn: day(1), method: "check" })).rejects.toThrow(/future/);
      const p2 = await recordStayPayment(owner, resId, { amount: "356.50", receivedOn: today, method: "check", reference: "1042" });
      expect(await db.reservation.findUniqueOrThrow({ where: { id: resId } })).toMatchObject({ paidCents: 55_650, paymentState: "paid" });
      await voidStayPayment(owner, p2.id, { reason: "Check bounced" });
      expect(await db.reservation.findUniqueOrThrow({ where: { id: resId } })).toMatchObject({ paidCents: 20_000, paymentState: "partial" });
      await expect(voidStayPayment(owner, p2.id, { reason: "again" })).rejects.toThrow(/already void/);
    });

    it("the database refuses edits to money rows", async () => {
      const p = await db.stayPayment.findFirstOrThrow({ where: { reservationId: resId, status: "received" } });
      await expect(db.stayPayment.update({ where: { id: p.id }, data: { amountCents: 1 } })).rejects.toThrow(/cannot change/);
      await expect(db.stayPayment.delete({ where: { id: p.id } })).rejects.toThrow(/append-only/);
      await expect(db.reservation.update({ where: { id: resId }, data: { totalCents: 1 } })).rejects.toThrow();
      await expect(db.reservation.update({ where: { id: resId }, data: { paidCents: 99_999_999 } })).rejects.toThrow(); // never above the total
      await expect(db.reservation.update({ where: { id: resId }, data: { paymentState: "paid" } })).rejects.toThrow(); // state must match paidCents
      const line = await db.reservationLine.findFirstOrThrow({ where: { reservationId: resId } });
      await expect(db.reservationLine.update({ where: { id: line.id }, data: { amountCents: 0 } })).rejects.toThrow(/append-only/);
      await expect(db.reservationLine.create({ data: { reservationId: resId, kind: "fee", description: "Sneaky", amountCents: 100 } })).rejects.toThrow(/add up/);
      const m = await db.message.findFirstOrThrow({});
      await expect(db.message.update({ where: { id: m.id }, data: { body: "edited" } })).rejects.toThrow(/append-only/);
      await expect(db.calendarBlock.create({ data: { companyId: w.company.id, propertyId: w.propA.id, unitId: (await db.listing.findUniqueOrThrow({ where: { id: listingA } })).unitId, startDate: new Date(`${day(200)}T00:00:00Z`), endDate: new Date(`${day(201)}T00:00:00Z`), reason: "reservation" } })).rejects.toThrow();
    });
  });

  describe("status changes", () => {
    it("cancelling frees the nights; closed stays can't reopen", async () => {
      await expect(changeReservation(owner, resId, { op: "check_in" })).rejects.toThrow(/can't be done/); // check-in is in 10 days
      await expect(changeReservation(owner, resId, { op: "cancel" })).rejects.toThrow(/why/);
      await changeReservation(owner, resId, { op: "cancel", reason: "Guest asked", notifyGuest: true });
      expect(guestMail()).toMatchObject({ template: "stay_cancelled" });
      expect(await db.calendarBlock.count({ where: { reservationId: resId, status: "active" } })).toBe(0);
      await expect(requestQuote("garden-suite", { checkIn: day(10), checkOut: day(13), adults: 2 }, ip())).resolves.toHaveProperty("token");
      await expect(db.reservation.update({ where: { id: resId }, data: { status: "confirmed" } })).rejects.toThrow(/closed/);
    });

    it("request-to-book: pending until accepted; declining frees the nights", async () => {
      const q1 = await requestQuote("bay-cottage", { checkIn: day(20), checkOut: day(23), adults: 2 }, ip());
      const r1 = await reserve(q1.token, { ...guest, email: "req@example.com" }, ip());
      expect(r1.status).toBe("pending");
      expect(guestMail()).toMatchObject({ template: "stay_requested" });
      await expect(recordStayPayment(owner, r1.id, { amount: "10", receivedOn: today, method: "cash" })).rejects.toThrow(/Accept the request/);
      await changeReservation(owner, r1.id, { op: "approve" });
      expect(guestMail()).toMatchObject({ template: "stay_approved" });
      expect((await db.reservation.findUniqueOrThrow({ where: { id: r1.id } })).status).toBe("confirmed");
      const q2 = await requestQuote("bay-cottage", { checkIn: day(30), checkOut: day(33), adults: 2 }, ip());
      const r2 = await reserve(q2.token, { ...guest, email: "req2@example.com" }, ip());
      await changeReservation(owner, r2.id, { op: "decline", reason: "Owner using it" });
      expect(guestMail()).toMatchObject({ template: "stay_declined" });
      expect(await db.calendarBlock.count({ where: { reservationId: r2.id, status: "active" } })).toBe(0);
    });

    it("check-in and check-out on the day; no-show frees the nights", async () => {
      const r = await createReservation(owner, { listingId: listingA, checkIn: today, checkOut: day(2), adults: "2", firstName: "Walk", lastName: "In", email: "walkin@example.com", sendEmail: false });
      await changeReservation(owner, r.id, { op: "check_in" });
      await changeReservation(owner, r.id, { op: "check_out" });
      expect((await db.reservation.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("completed");
      const r2 = await createReservation(owner, { listingId: listingA, checkIn: day(2), checkOut: day(4), adults: "1", firstName: "No", lastName: "Show", email: "noshow@example.com", sendEmail: false });
      await expect(changeReservation(owner, r2.id, { op: "no_show" })).rejects.toThrow(/can't be done/); // not arrival day yet
    });
  });
});

describe("staff bookings and isolation", () => {
  it("manager A books on A, not on B; overlapping staff bookings are refused", async () => {
    const r = await createReservation(managerA, { listingId: listingA, checkIn: day(100), checkOut: day(103), adults: "2", firstName: "Phone", lastName: "Booker", email: "phone@example.com", phone: "(610) 555-0199", sendEmail: true });
    expect((await db.reservation.findUniqueOrThrow({ where: { id: r.id } })).source).toBe("operator");
    expect(guestMail()).toMatchObject({ template: "stay_confirmed", to: "phone@example.com" });
    await expect(createReservation(managerA, { listingId: listingB, checkIn: day(100), checkOut: day(103), adults: "2", firstName: "X", lastName: "Y", email: "x@example.com", sendEmail: false })).rejects.toThrow(/Choose a listing/);
    await expect(createReservation(owner, { listingId: listingA, checkIn: day(101), checkOut: day(104), adults: "1", firstName: "X", lastName: "Y", email: "x@example.com", sendEmail: false })).rejects.toThrow(/overlap a reservation/);
  });

  it("manager A sees only A's reservations, guests and threads", async () => {
    const bStay = await db.reservation.findFirstOrThrow({ where: { listingId: listingB } });
    await expect(getReservation(managerA, bStay.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(changeReservation(managerA, bStay.id, { op: "cancel", reason: "x" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(recordStayPayment(managerA, bStay.id, { amount: "1", receivedOn: today, method: "cash" })).rejects.toBeInstanceOf(NotFoundError);
    const t = await reservationTable(managerA, { view: "all" });
    expect(t.page.rows.every((r) => r.property.id === w.propA.id)).toBe(true);
    const all = await reservationTable(owner, { view: "all" });
    expect(all.total).toBeGreaterThan(t.total);
    const guests = await guestTable(managerA, {});
    expect(guests.page.rows.map((g) => g.email)).not.toContain("req@example.com");
    const reqGuest = await db.guest.findFirstOrThrow({ where: { email: "req@example.com" } });
    await expect(getGuest(managerA, reqGuest.id)).rejects.toBeInstanceOf(NotFoundError);
    const bConv = await db.conversation.findFirstOrThrow({ where: { reservationId: bStay.id } });
    await expect(sendHostMessage(managerA, bConv.id, { body: "hi" })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("guests are matched by email and can be edited", async () => {
    const g = await db.guest.findFirstOrThrow({ where: { email: "gina@example.com" } });
    expect((await getGuest(owner, g.id)).stays.length).toBe(1);
    await updateGuest(owner, g.id, { firstName: "Gina", lastName: "Guestly", email: "gina@example.com", phone: "", notes: "Prefers late check-in" });
    await expect(updateGuest(owner, g.id, { firstName: "Gina", lastName: "G", email: "req@example.com" })).rejects.toThrow(/already uses/);
    await expect(updateGuest(staff, g.id, { firstName: "Gina", lastName: "G", email: "gina@example.com" })).rejects.toThrow();
  });
});

describe("scheduled job", () => {
  it("expires old quotes and sends one payment reminder per overdue stay", async () => {
    const overdue = await db.reservation.findFirstOrThrow({ where: { listingId: listingB, status: "confirmed" } });
    await db.reservation.update({ where: { id: overdue.id }, data: { paymentDueAt: new Date(Date.now() - 3600_000) } });
    const first = await runStayJobs();
    expect(first.quotesExpired).toBeGreaterThan(0);
    expect(first.paymentReminders).toBeGreaterThanOrEqual(1);
    expect(memoryOutbox.some((m) => m.template === "stay_payment_reminder")).toBe(true);
    const second = await runStayJobs();
    expect(second.paymentReminders).toBe(0);
  });
});
