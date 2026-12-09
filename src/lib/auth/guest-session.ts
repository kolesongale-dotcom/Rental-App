import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { isProduction } from "@/lib/env";
import { hashToken, newToken } from "./tokens";

/**
 * Optional guest accounts on the booking site (D-085 step 5). Separate table and cookie from staff
 * and tenants; the cookie is only sent to /stay. Guests can always use their private trip links
 * instead; an account just keeps their trips in one place behind a password.
 */
export const GUEST_COOKIE = "rp_guest";
const GUEST_COOKIE_PATH = "/stay";
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const TOUCH_EVERY_MS = 5 * 60 * 1000;

export type GuestAccountContext = { sessionId: string; accountId: string; companyId: string; email: string };

export async function createGuestSession(accountId: string, meta: { ip?: string | null; userAgent?: string | null } = {}) {
  const token = newToken();
  const expiresAt = new Date(Date.now() + SESSION_MS);
  await db.guestSession.create({ data: { tokenHash: hashToken(token), accountId, expiresAt, ip: meta.ip ?? null, userAgent: meta.userAgent ?? null } });
  (await cookies()).set(GUEST_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: isProduction(), path: GUEST_COOKIE_PATH, expires: expiresAt });
}

export const getGuestAccount = cache(async (): Promise<GuestAccountContext | null> => {
  const token = (await cookies()).get(GUEST_COOKIE)?.value;
  if (!token) return null;
  const s = await db.guestSession.findUnique({ where: { tokenHash: hashToken(token) }, include: { account: { select: { id: true, companyId: true, email: true } } } });
  if (!s || s.expiresAt.getTime() <= Date.now()) return null;
  if (Date.now() - s.lastSeenAt.getTime() > TOUCH_EVERY_MS) await db.guestSession.update({ where: { id: s.id }, data: { lastSeenAt: new Date() } }).catch(() => {});
  return { sessionId: s.id, accountId: s.account.id, companyId: s.account.companyId, email: s.account.email };
});

export async function endGuestSession() {
  const jar = await cookies();
  const token = jar.get(GUEST_COOKIE)?.value;
  if (token) await db.guestSession.deleteMany({ where: { tokenHash: hashToken(token) } });
  jar.set(GUEST_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: isProduction(), path: GUEST_COOKIE_PATH, maxAge: 0 });
}
