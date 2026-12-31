/**
 * D-085 step 5: guests only send requests (dates held, "we'll reply within 72 hours"); staff
 * accept or decline and may set the price; unanswered requests remind staff after 72 hours;
 * guests may keep their trips in an optional password account.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { addDays, todayIn } from "@/lib/dates";
import type { StaffContext } from "@/lib/permissions/context";
import { saveBookingPage, setBookingVisible } from "@/server/st/listings";
import { savePriceSettings } from "@/server/st/prices";
import { changeReservation } from "@/server/st/reservations";
import { remindWaitingRequests } from "@/server/st/booking";
import { memoryOutbox } from "@/lib/mail";
import { reservationOpAction, sendHostMessageAction } from "@/app/(staff)/st/actions";
import { requestQuote } from "@/server/stay/site";
import { myTrips, saveTripToAccount } from "@/server/stay/accounts";
import { guestAccessAction, guestSignOutAction, reserveAction, saveTripAction } from "@/app/stay/actions";
import { buildWorld, signIn } from "../support/fixtures";
import { jar } from "../support/setup";

let w: Awaited<ReturnType<typeof buildWorld>>;
let owner: StaffContext;
let slug: string;
let unit: string;
const today = todayIn("America/New_York");
const day = (n: number) => addDays(today, n);
const guest = (email: string, extra: Record<string, unknown> = {}) => ({ firstName: "Pat", lastName: "Lee", email, phone: "", guestNotes: "", acceptTerms: true, ...extra });

async function request(from: number, to: number, email: string, extra: Record<string, unknown> = {}) {
  const { token } = await requestQuote(slug, { checkIn: day(from), checkOut: day(to), adults: 2 }, `10.1.0.${from}`);
  const r = await reserveAction(token, guest(email, extra));
  expect(r.ok, JSON.stringify(r)).toBe(true);
  const res = await db.reservation.findFirstOrThrow({ where: { checkIn: new Date(`${day(from)}T00:00:00Z`), unitId: unit } });
  return { ...r, res, tripToken: String(r.values?.path).split("/").pop()! };
}

beforeAll(async () => {
  w = await buildWorld();
  ({ ctx: owner } = await signIn(w.owner.id));
  unit = (await db.unit.create({ data: { propertyId: w.propA.id, name: "Dune House", slug: "dune-house", kind: "short_term", capacity: 6 } })).id;
  await saveBookingPage(owner, unit, { checkInTime: "16:00", checkOutTime: "10:00", houseRules: "" });
  await setBookingVisible(owner, unit, true);
  slug = (await db.listing.findFirstOrThrow({ where: { unitId: unit } })).slug;
});

describe("requests and prices set on accept", () => {
  it("a guest's booking is always a request that holds the dates", async () => {
    expect((await db.listing.findFirstOrThrow({ where: { unitId: unit } })).bookingMode).toBe("request");
    const { res, message } = await request(30, 37, "pat@example.com");
    expect(res.status).toBe("pending");
    expect(message).toBe("Request sent.");
    expect(await db.calendarBlock.count({ where: { reservationId: res.id, status: "active" } })).toBe(1);
  });

  it("a 'to be confirmed' request can't be accepted without a price; with one, the difference is a line", async () => {
    const res = await db.reservation.findFirstOrThrow({ where: { unitId: unit, status: "pending" } });
    expect(res.totalCents).toBe(0);
    await expect(changeReservation(owner, res.id, { op: "approve" })).rejects.toThrow(/to be confirmed/);
    await changeReservation(owner, res.id, { op: "approve", total: "1,850" });
    const after = await db.reservation.findUniqueOrThrow({ where: { id: res.id }, include: { lines: true } });
    expect(after).toMatchObject({ status: "confirmed", totalCents: 185000, adjustmentCents: 185000 });
    expect(after.lines.find((l) => l.kind === "adjustment")).toMatchObject({ amountCents: 185000, description: "Price confirmed by host" });
    // Once accepted, the price is fixed (database guard).
    await expect(db.reservation.update({ where: { id: res.id }, data: { totalCents: 1, adjustmentCents: 1 - after.lodgingCents - after.feeCents - after.taxCents } })).rejects.toThrow(/only be set while it is a request/);
  });

  it("a priced request keeps its price when the box is left as is, or takes a new one", async () => {
    await savePriceSettings(owner, unit, { nightly: "200", monthly: "" });
    const a = (await request(50, 53, "kim@example.com")).res;
    expect(a.totalCents).toBe(60000);
    await changeReservation(owner, a.id, { op: "approve", total: "" });
    expect((await db.reservation.findUniqueOrThrow({ where: { id: a.id } })).totalCents).toBe(60000);
    const b = (await request(60, 63, "kim@example.com")).res;
    await changeReservation(owner, b.id, { op: "approve", total: "550" });
    const bb = await db.reservation.findUniqueOrThrow({ where: { id: b.id } });
    expect(bb).toMatchObject({ totalCents: 55000, adjustmentCents: -5000 });
  });

  it("staff get one reminder for a request unanswered after 72 hours", async () => {
    const r = (await request(70, 72, "lou@example.com")).res;
    expect(await remindWaitingRequests(new Date(Date.now() + 71 * 3_600_000))).toBe(0);
    expect(await remindWaitingRequests(new Date(Date.now() + 73 * 3_600_000))).toBe(1);
    expect(await remindWaitingRequests(new Date(Date.now() + 99 * 3_600_000))).toBe(0);
    const n = await db.notification.findMany({ where: { kind: "request_waiting" } });
    expect(n.length).toBeGreaterThan(0);
    expect(n[0].href).toBe(`/st/reservations/${r.id}`);
    expect((await db.reservation.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("pending"); // still held
  });
});

describe("optional guest accounts", () => {
  it("a password at checkout makes an account holding that trip", async () => {
    jar.clear();
    const { res } = await request(80, 82, "Ana@Example.com", { password: "sea-breeze-2027" });
    const mine = await myTrips();
    expect(mine?.email).toBe("ana@example.com");
    expect(mine?.trips.map((t) => t.code)).toEqual([res.confirmationCode]);
    expect(await db.guestAccount.findFirstOrThrow({ where: { email: "ana@example.com" } })).not.toHaveProperty("password");
  });

  it("signed in, the next request is saved to the account too", async () => {
    await request(90, 92, "ana@example.com");
    expect((await myTrips())?.trips).toHaveLength(2);
  });

  it("someone else's email can't reach the account or its trips", async () => {
    await guestSignOutAction();
    expect(await myTrips()).toBeNull();
    // A stranger requests with Ana's email and a different password: the request goes through, the account doesn't open.
    const r = await request(100, 102, "ana@example.com", { password: "not-anas-password" });
    expect(r.message).toMatch(/wasn't saved to an account/);
    expect(await myTrips()).toBeNull();
    const wrong = await guestAccessAction({ email: "ana@example.com", password: "guessing-wrong" });
    expect(wrong.ok).toBeFalsy();
    // A trip already in Ana's account can't be moved to another.
    const other = await db.guestAccount.create({ data: { companyId: w.company.id, email: "eve@example.com", passwordHash: "x" } });
    const anas = await db.reservation.findFirstOrThrow({ where: { guestAccount: { email: "ana@example.com" } } });
    await expect(saveTripToAccount(anas.id, other.id)).rejects.toThrow(/another account/);
  });

  it("signing in from a trip page saves that trip; the trip link works without any account", async () => {
    const r = await request(110, 112, "bo@example.com");
    expect((await saveTripAction(r.tripToken)).ok).toBeFalsy();
    expect(await guestAccessAction({ email: "bo@example.com", password: "bo-password-123", mode: "create" }, r.tripToken)).toMatchObject({ ok: true });
    expect((await myTrips())?.trips.map((t) => t.code)).toEqual([r.res.confirmationCode]);
    expect((await guestAccessAction({ email: "bo@example.com", password: "short", mode: "create" })).errors?.password).toMatch(/10 characters/);
  });
});

describe("what staff are told about the guest's email (D-088)", () => {
  it("says the guest was emailed only when they were", async () => {
    await signIn(w.owner.id);
    const { res } = await request(200, 203, "gus@example.com");
    const conv = await db.conversation.findFirstOrThrow({ where: { reservationId: res.id } });
    const down = vi.spyOn(memoryOutbox, "push").mockImplementation(() => { throw new Error("mail service down"); });
    expect(await reservationOpAction(res.id, { op: "approve" })).toMatchObject({ ok: true, warn: true, message: expect.stringMatching(/^Request accepted\. The email to the guest didn't go out/) });
    expect(await sendHostMessageAction(conv.id, { body: "Hello" })).toMatchObject({ ok: true, warn: true });
    down.mockRestore();
    // The change itself was saved.
    expect((await db.reservation.findUniqueOrThrow({ where: { id: res.id } })).status).toBe("confirmed");
    expect(await sendHostMessageAction(conv.id, { body: "Hello again" })).toMatchObject({ ok: true, message: "Message posted on their trip page. The guest was emailed." });
    // Cancelling without telling the guest says nothing about email.
    expect((await reservationOpAction(res.id, { op: "cancel", reason: "Test" })).message).toBe("Reservation cancelled. The nights are open again.");
  });
});
