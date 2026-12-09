/**
 * D-085 step 1: a short-term unit's booking page lives on the unit. The first save creates
 * it (hidden), the title follows the unit name, photos are shrunk, ordered and only public
 * once the page shows on the booking site.
 */
import { beforeAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import { db } from "@/lib/db";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { ForbiddenError } from "@/lib/permissions/context";
import { addPhotos, bookingSiteUnits, changePhoto, getBookingPage, listingUnitHref, photoBytes, saveBookingPage, setBookingVisible, type BookingPageInput } from "@/server/st/listings";
import { updateUnit } from "@/server/portfolio";
import { ValidationError } from "@/server/errors";
import { buildWorld, signIn } from "../support/fixtures";

let w: Awaited<ReturnType<typeof buildWorld>>;
let owner: StaffContext;
let managerA: StaffContext;
let staff: StaffContext;
let unit: string;

const page = (over: Partial<BookingPageInput> = {}): BookingPageInput => ({
  subtitle: "Dogs welcome",
  description: "Two blocks to the beach.",
  bedrooms: [{ name: "Bedroom 1", beds: ["Queen"] }, { name: "Bedroom 2", beds: ["Bunk Bed", "Full", "Twin"] }],
  amenities: ["Wi-Fi", "Washer/Dryer", "Wi-Fi", "Outdoor pizza oven"],
  activities: ["Fishing"],
  features: ["Deck"],
  houseRules: "No smoking\nOver 25 only",
  additionalInfo: "Off-season check-in after 9 a.m.",
  petsAllowed: true,
  checkInTime: "15:00",
  checkOutTime: "10:00",
  securityDeposit: "250",
  petDeposit: "500",
  shortStayDeposit: "150",
  contactName: "Front desk",
  contactEmail: "desk@example.com",
  contactPhone: "",
  ...over,
});

const png = async () => new File([new Uint8Array(await sharp({ create: { width: 3000, height: 1500, channels: 3, background: "#3366aa" } }).png().toBuffer())], "beach.png", { type: "image/png" });

beforeAll(async () => {
  w = await buildWorld();
  ({ ctx: owner } = await signIn(w.owner.id));
  ({ ctx: managerA } = await signIn(w.managerA.id));
  ({ ctx: staff } = await signIn(w.staffNone.id));
  unit = (await db.unit.create({ data: { propertyId: w.propA.id, name: "309 E 25th", slug: "309-e-25th", kind: "short_term", capacity: 8 } })).id;
});

describe("booking page on the unit", () => {
  it("is empty until the first save, which creates a hidden page titled with the unit name", async () => {
    expect((await getBookingPage(managerA, unit)).listing).toBeNull();
    await expect(setBookingVisible(managerA, unit, true)).rejects.toThrow(ValidationError);
    await saveBookingPage(managerA, unit, page());
    const p = await getBookingPage(managerA, unit);
    const l = p.listing!;
    expect(l.title).toBe("309 E 25th");
    expect(l.status).toBe("draft");
    expect(l.bookingMode).toBe("request");
    expect(l.amenities).toEqual(["Wi-Fi", "Washer/Dryer", "Outdoor pizza oven"]);
    expect(p.bedrooms).toEqual([{ name: "Bedroom 1", beds: ["Queen"] }, { name: "Bedroom 2", beds: ["Bunk Bed", "Full", "Twin"] }]);
    expect([l.securityDepositCents, l.petDepositCents, l.shortStayDepositCents]).toEqual([25000, 50000, 15000]);
    expect(l.contactPhone).toBeNull();
  });

  it("saves over the same page and keeps blank deposits as 'use the standard one'", async () => {
    await saveBookingPage(managerA, unit, page({ petDeposit: "", bedrooms: [] }));
    const all = await db.listing.findMany({ where: { unitId: unit } });
    expect(all).toHaveLength(1);
    expect(all[0].petDepositCents).toBeNull();
    expect(all[0].bedroomDetails).toEqual([]);
  });

  it("rejects bad input, long-term units and people outside the property", async () => {
    await expect(saveBookingPage(managerA, unit, page({ contactEmail: "not-an-email" }))).rejects.toThrow();
    await expect(saveBookingPage(managerA, unit, page({ bedrooms: [{ name: "Loft", beds: ["Hammock" as never] }] }))).rejects.toThrow();
    await expect(saveBookingPage(managerA, w.unitA.id, page())).rejects.toThrow(ValidationError); // long-term
    await expect(getBookingPage(staff, unit)).rejects.toThrow(NotFoundError);
    await expect(saveBookingPage(staff, unit, page())).rejects.toThrow(NotFoundError);
  });

  it("follows the unit's name when it is renamed", async () => {
    const u = await db.unit.findUniqueOrThrow({ where: { id: unit } });
    await updateUnit(owner, w.propA.id, unit, { name: "Seaside Condo", status: u.status, kind: u.kind, capacity: "8" } as never);
    expect((await db.listing.findFirstOrThrow({ where: { unitId: unit } })).title).toBe("Seaside Condo");
  });

  it("shows on and off the booking site and lists every short-term unit", async () => {
    await setBookingVisible(managerA, unit, true);
    const rows = await bookingSiteUnits(managerA);
    expect(rows.find((r) => r.id === unit)?.page?.live).toBe(true);
    const l = await db.listing.findFirstOrThrow({ where: { unitId: unit } });
    expect(await listingUnitHref(managerA, l.id)).toBe(`/lt/properties/${w.propA.id}/units/${unit}/booking`);
    await setBookingVisible(managerA, unit, false);
    expect((await db.listing.findUniqueOrThrow({ where: { id: l.id } })).status).toBe("draft");
  });
});

describe("photos", () => {
  it("shrinks uploads to 2000 px JPEGs and refuses files that aren't photos", async () => {
    await addPhotos(managerA, unit, [await png(), await png(), await png()]);
    const photos = await db.listingPhoto.findMany({ where: { listing: { unitId: unit } }, orderBy: { position: "asc" }, include: { file: true } });
    expect(photos.map((p) => p.position)).toEqual([0, 1, 2]);
    expect(photos[0].file.mimeType).toBe("image/jpeg");
    const got = await photoBytes(photos[0].id, managerA);
    expect((await sharp(Buffer.from(got!.bytes)).metadata()).width).toBe(2000);
    await expect(addPhotos(managerA, unit, [new File([new TextEncoder().encode("%PDF-1.4 hi")], "doc.pdf")])).rejects.toThrow(ValidationError);
    await expect(addPhotos(staff, unit, [await png()])).rejects.toThrow(NotFoundError);
  });

  it("reorders and removes photos, keeping positions without gaps", async () => {
    const ids = (await db.listingPhoto.findMany({ where: { listing: { unitId: unit } }, orderBy: { position: "asc" } })).map((p) => p.id);
    await changePhoto(managerA, unit, ids[2], { op: "first" });
    await changePhoto(managerA, unit, ids[0], { op: "down" });
    let order = (await db.listingPhoto.findMany({ where: { listing: { unitId: unit } }, orderBy: { position: "asc" } })).map((p) => p.id);
    expect(order).toEqual([ids[2], ids[1], ids[0]]);
    await changePhoto(managerA, unit, ids[1], { op: "delete" });
    const rows = await db.listingPhoto.findMany({ where: { listing: { unitId: unit } }, orderBy: { position: "asc" } });
    order = rows.map((p) => p.id);
    expect(order).toEqual([ids[2], ids[0]]);
    expect(rows.map((p) => p.position)).toEqual([0, 1]);
  });

  it("serves photos to anyone only while the page shows on the booking site", async () => {
    const [first] = await db.listingPhoto.findMany({ where: { listing: { unitId: unit } }, orderBy: { position: "asc" } });
    expect(await photoBytes(first.id, null)).toBeNull(); // hidden page
    expect(await photoBytes(first.id, staff)).toBeNull(); // no access to the property
    expect(await photoBytes(first.id, managerA)).not.toBeNull();
    await setBookingVisible(managerA, unit, true);
    expect((await photoBytes(first.id, null))?.isPublic).toBe(true);
    await expect(setBookingVisible(staff, unit, false)).rejects.toThrow(NotFoundError);
  });
});

void ForbiddenError;
