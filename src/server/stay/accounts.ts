import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { hit } from "@/lib/auth/rate-limit";
import { burnPasswordCheck, hashPassword, verifyPassword } from "@/lib/auth/password";
import { createGuestSession, endGuestSession, getGuestAccount } from "@/lib/auth/guest-session";
import { fromDb } from "@/lib/dates";
import { ValidationError } from "../errors";
import { tripUrl } from "../st/booking";
import { siteCompany } from "./site";

/**
 * Optional guest accounts (D-085 step 5). The private trip link always works; an account is a
 * password-protected list of the trips its owner saved to it. A trip joins an account only from
 * someone holding that trip (its checkout or its trip link) — never by email alone, because email
 * addresses aren't verified (no email service yet). So an account can't see anyone else's trips.
 * There's no "forgot password" email yet: the trip links keep working, and a new account can be made.
 */

const email = z.string().trim().toLowerCase().email("Enter a valid email address.").max(254);
const password = z.string().min(10, "Use at least 10 characters.").max(200, "That's too long.");
export const accountInput = z.object({ email, password, mode: z.enum(["sign_in", "create"]).default("sign_in") });

async function limit(key: string, max: number) {
  const r = await hit(key, max, 15 * 60);
  if (!r.ok) throw new ValidationError("Too many tries. Please wait a few minutes and try again.");
}

/** Sign in, or make an account (mode "create"). Sets the session cookie. Returns the account id. */
export async function guestAccess(input: z.input<typeof accountInput>, meta: { ip?: string | null; userAgent?: string | null } = {}) {
  const d = accountInput.parse(input);
  await limit(`guest-login:${meta.ip ?? "unknown"}`, 20);
  await limit(`guest-login-email:${d.email}`, 10);
  const company = await siteCompany();
  if (!company) throw new ValidationError("This site isn't set up yet.");
  const existing = await db.guestAccount.findUnique({ where: { companyId_email: { companyId: company.id, email: d.email } } });
  if (d.mode === "create" && !existing) {
    const a = await db.guestAccount.create({ data: { companyId: company.id, email: d.email, passwordHash: await hashPassword(d.password) } });
    await audit({ action: "guest_account.create", actorId: null, companyId: company.id, targetType: "GuestAccount", targetId: a.id, ip: meta.ip ?? undefined });
    await createGuestSession(a.id, meta);
    return a.id;
  }
  if (!existing) {
    await burnPasswordCheck(d.password);
    throw new ValidationError("That email and password don't match an account. New here? Choose “Make an account”.", "password");
  }
  if (!(await verifyPassword(existing.passwordHash, d.password)))
    throw new ValidationError(d.mode === "create" ? "That email already has an account, and the password doesn't match it. Sign in instead." : "That email and password don't match an account.", "password");
  await db.guestAccount.update({ where: { id: existing.id }, data: { lastLoginAt: new Date() } });
  await createGuestSession(existing.id, meta);
  return existing.id;
}

export async function guestSignOut() {
  await endGuestSession();
}

/** Put a trip in an account. Only callers that hold the trip (checkout, trip link) may call this. */
export async function saveTripToAccount(reservationId: string, accountId: string) {
  const moved = await db.reservation.updateMany({ where: { id: reservationId, OR: [{ guestAccountId: null }, { guestAccountId: accountId }] }, data: { guestAccountId: accountId } });
  if (moved.count !== 1) throw new ValidationError("This trip is already saved to another account.");
}

/** The signed-in guest's trips, newest first. */
export async function myTrips() {
  const me = await getGuestAccount();
  if (!me) return null;
  const rows = await db.reservation.findMany({
    where: { guestAccountId: me.accountId },
    orderBy: { checkIn: "desc" },
    take: 100,
    select: { id: true, confirmationCode: true, status: true, checkIn: true, checkOut: true, totalCents: true, listing: { select: { title: true } } },
  });
  return { email: me.email, trips: rows.map((r) => ({ code: r.confirmationCode, status: r.status, checkIn: fromDb(r.checkIn), checkOut: fromDb(r.checkOut), totalCents: r.totalCents, title: r.listing.title, path: new URL(tripUrl(r.id)).pathname })) };
}
