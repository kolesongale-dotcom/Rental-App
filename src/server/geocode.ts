import "server-only";
import { db } from "@/lib/db";

/**
 * Map pins for the booking site (D-085). The property's street address is looked up once on
 * OpenStreetMap's Nominatim service and the result is kept on the property, together with the
 * address it was found for, so an edited address is looked up again. A failed lookup is retried
 * after a day at most. Only the address is sent: no names, no other details. Set GEOCODER=off to
 * skip lookups (tests do).
 */

const RETRY_MS = 24 * 3600_000;

export type MapPin = { lat: number; lng: number };

type PropertyAddress = { id: string; address1: string; city: string; state: string; zip: string; latitude: number | null; longitude: number | null; geocodedAt: Date | null; geocodedFor: string | null };

export const addressLine = (p: Pick<PropertyAddress, "address1" | "city" | "state" | "zip">) => `${p.address1}, ${p.city}, ${p.state} ${p.zip}`;

export async function propertyPin(p: PropertyAddress): Promise<MapPin | null> {
  const query = addressLine(p);
  const known = p.geocodedFor === query;
  if (known && p.latitude !== null && p.longitude !== null) return { lat: p.latitude, lng: p.longitude };
  if (known && p.geocodedAt && Date.now() - p.geocodedAt.getTime() < RETRY_MS) return null;
  if (process.env.GEOCODER === "off" || process.env.VITEST) return null;
  const pin = await lookup(query);
  await db.property.update({ where: { id: p.id }, data: { latitude: pin?.lat ?? null, longitude: pin?.lng ?? null, geocodedAt: new Date(), geocodedFor: query } });
  return pin;
}

async function lookup(query: string): Promise<MapPin | null> {
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=us&q=${encodeURIComponent(query)}`;
    const res = await fetch(url, { headers: { "User-Agent": "rentals-booking-site/1.0", "Accept-Language": "en" }, signal: AbortSignal.timeout(4000), cache: "no-store" });
    if (!res.ok) return null;
    const rows = (await res.json()) as { lat?: string; lon?: string }[];
    const lat = Number(rows[0]?.lat);
    const lng = Number(rows[0]?.lon);
    return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
  } catch {
    return null;
  }
}
