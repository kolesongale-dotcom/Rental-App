/**
 * D-086 (D-085 step 6): one Payment page for tenants and guests. The app takes no payments; the
 * page lists the company's ways to pay, labelled with what is being paid.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { memoryOutbox } from "@/lib/mail";
import { addDays, todayIn } from "@/lib/dates";
import type { StaffContext } from "@/lib/permissions/context";
import { ForbiddenError } from "@/lib/permissions/context";
import { changePaymentOption, getPaymentPage, hasPaymentPage, paymentPagePath, payUrlFor, publicPaymentPage, savePaymentNote, savePaymentOption } from "@/server/payment-page";
import { saveBookingPage, setBookingVisible } from "@/server/st/listings";
import { savePriceSettings } from "@/server/st/prices";
import { changeReservation } from "@/server/st/reservations";
import { requestQuote, reserve, getTrip } from "@/server/stay/site";
import { buildWorld, signIn } from "../support/fixtures";

let w: Awaited<ReturnType<typeof buildWorld>>;
let owner: StaffContext;
let managerA: StaffContext;

beforeAll(async () => {
  w = await buildWorld();
  ({ ctx: owner } = await signIn(w.owner.id));
  ({ ctx: managerA } = await signIn(w.managerA.id));
});

describe("editing the Payment page", () => {
  it("needs company settings permission", async () => {
    await expect(getPaymentPage(managerA)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(savePaymentOption(managerA, null, { label: "Zelle", instructions: "x" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("each method needs only a name; a link must be https", async () => {
    expect(await hasPaymentPage(w.company.id)).toBe(false);
    await savePaymentOption(owner, null, { label: "Cash in person" });
    await expect(savePaymentOption(owner, null, { label: "Card", url: "http://pay.example.com" })).rejects.toThrow(/https/);
    await expect(savePaymentOption(owner, null, { label: "", instructions: "x" })).rejects.toThrow(/name/);
    await savePaymentOption(owner, null, { label: "Zelle", instructions: "Send to pay@example.com" });
    await savePaymentOption(owner, null, { label: "Card", url: "https://pay.example.com/abc" });
    await savePaymentOption(owner, null, { label: "Old way", instructions: "Hidden", isActive: false });
    await savePaymentNote(owner, { note: "Rent is due on the 1st." });
    expect(await hasPaymentPage(w.company.id)).toBe(true);
  });

  it("can be reordered and removed", async () => {
    const byName = (n: string) => p.options.find((o) => o.label === n)!;
    const p = await getPaymentPage(owner);
    expect(p.options.map((o) => o.label)).toEqual(["Cash in person", "Zelle", "Card", "Old way"]);
    await changePaymentOption(owner, byName("Card").id, "up");
    await changePaymentOption(owner, byName("Card").id, "up");
    expect((await getPaymentPage(owner)).options.map((o) => o.label)).toEqual(["Card", "Cash in person", "Zelle", "Old way"]);
    await changePaymentOption(owner, byName("Old way").id, "delete");
    expect((await getPaymentPage(owner)).options).toHaveLength(3);
  });
});

describe("the public page and where people are sent", () => {
  it("shows only the shown options, with a checked reference and amount", async () => {
    const p = (await publicPaymentPage({ ref: "inv-2027-0004", amount: "1250.00" }))!;
    expect(p.options.map((o) => o.label)).toEqual(["Card", "Cash in person", "Zelle"]);
    expect(p).toMatchObject({ ref: "INV-2027-0004", amountCents: 125000, note: "Rent is due on the 1st." });
    const odd = (await publicPaymentPage({ ref: "<script>", amount: "1e9" }))!;
    expect(odd).toMatchObject({ ref: null, amountCents: null });
    expect(paymentPagePath({ ref: "RAB12CD3", amountCents: 99900 })).toBe("/pay?ref=RAB12CD3&amount=999.00");
  });

  it("a lease's own link still wins; otherwise the Payment page", async () => {
    expect(await payUrlFor(w.company.id, "https://lease.example.com/pay", { ref: "INV-1" })).toBe("https://lease.example.com/pay");
    expect(await payUrlFor(w.company.id, null, { ref: "INV-2027-0001", amountCents: 100 })).toBe("http://localhost:3100/pay?ref=INV-2027-0001&amount=1.00");
  });

  it("an accepted guest is sent to the Payment page, not an old listing link", async () => {
    const unit = (await db.unit.create({ data: { propertyId: w.propA.id, name: "Bay Loft", slug: "bay-loft", kind: "short_term", capacity: 4 } })).id;
    const listingId = await saveBookingPage(owner, unit, { checkInTime: "16:00", checkOutTime: "10:00", houseRules: "" });
    await db.listing.update({ where: { id: listingId }, data: { paymentLinkUrl: "https://old-listing.example.com" } });
    await setBookingVisible(owner, unit, true);
    await savePriceSettings(owner, unit, { nightly: "150", monthly: "" });
    const slug = (await db.listing.findUniqueOrThrow({ where: { id: listingId } })).slug;
    const today = todayIn("America/New_York");
    const { token } = await requestQuote(slug, { checkIn: addDays(today, 40), checkOut: addDays(today, 42), adults: 2 }, "10.9.0.1");
    const r = await reserve(token, { firstName: "Jo", lastName: "Fox", email: "jo@example.com", acceptTerms: true }, "10.9.0.1");
    await changeReservation(owner, r.id, { op: "approve" });
    const mail = memoryOutbox.filter((m) => m.to === "jo@example.com").at(-1)!;
    expect(mail.subject).toMatch(/Accepted/);
    expect(mail.text).toContain(`http://localhost:3100/pay?ref=${r.confirmationCode}&amount=300.00`);
    expect(mail.text).not.toContain("old-listing");
    const trip = (await getTrip(new URL(r.tripUrl).pathname.split("/").pop()!))!;
    expect(trip.money.paymentLinkUrl).toContain("/pay?ref=");
  });
});
