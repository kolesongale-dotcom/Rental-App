import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { isProduction } from "@/lib/env";
import { hashToken, newToken } from "./tokens";
import { resolveScope } from "@/lib/permissions/authorize";
import type { StaffContext } from "@/lib/permissions/context";

export const STAFF_COOKIE = "rp_staff";
const SHORT_SESSION_MS = 12 * 60 * 60 * 1000; // 12 hours
const REMEMBER_SESSION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const TOUCH_EVERY_MS = 5 * 60 * 1000;

export async function createStaffSession(
  userId: string,
  opts: { remember: boolean; ip?: string | null; userAgent?: string | null },
) {
  const token = newToken();
  const expiresAt = new Date(Date.now() + (opts.remember ? REMEMBER_SESSION_MS : SHORT_SESSION_MS));
  await db.session.create({
    data: {
      tokenHash: hashToken(token),
      kind: "staff",
      userId,
      expiresAt,
      ip: opts.ip ?? null,
      userAgent: opts.userAgent ?? null,
    },
  });
  const jar = await cookies();
  jar.set(STAFF_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction(),
    path: "/",
    // Without "remember me" the cookie ends with the browser session.
    ...(opts.remember ? { expires: expiresAt } : {}),
  });
}

/** Resolve a raw cookie token into a full staff context, or null. */
export async function contextFromToken(token: string | undefined | null): Promise<StaffContext | null> {
  if (!token) return null;
  const session = await db.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: {
      user: {
        include: {
          memberships: {
            take: 1,
            orderBy: { createdAt: "asc" },
            include: {
              role: { include: { permissions: true } },
              propertyAccess: { select: { propertyId: true } },
            },
          },
        },
      },
    },
  });
  if (!session || session.kind !== "staff") return null;
  if (session.expiresAt.getTime() <= Date.now()) return null;
  const { user } = session;
  if (user.status !== "active") return null;
  const membership = user.memberships[0];
  if (!membership) return null;

  const permissions = new Set(membership.role.isActive ? membership.role.permissions.map((p) => p.permission) : []);

  if (Date.now() - session.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
    await db.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date() } });
  }

  return {
    sessionId: session.id,
    userId: user.id,
    name: user.name,
    email: user.email,
    companyId: membership.companyId,
    membershipId: membership.id,
    role: {
      id: membership.role.id,
      key: membership.role.key,
      name: membership.role.name,
      isSystem: membership.role.isSystem,
    },
    permissions,
    propertyScope: resolveScope(
      permissions,
      membership.propertyAccess.map((a) => a.propertyId),
    ),
  };
}

/** The signed-in staff member for this request (deduped per request), or null. */
export const getStaffContext = cache(async (): Promise<StaffContext | null> => {
  const jar = await cookies();
  return contextFromToken(jar.get(STAFF_COOKIE)?.value);
});

/** For pages and layouts: redirect to /login when signed out. */
export async function requireStaff(): Promise<StaffContext> {
  const ctx = await getStaffContext();
  if (!ctx) redirect("/login");
  return ctx;
}

export async function destroyCurrentSession() {
  const jar = await cookies();
  const token = jar.get(STAFF_COOKIE)?.value;
  if (token) await db.session.deleteMany({ where: { tokenHash: hashToken(token) } });
  jar.delete(STAFF_COOKIE);
}

/** Sign a user out everywhere (password reset, disable). Optionally keep one session. */
export async function revokeUserSessions(userId: string, exceptSessionId?: string) {
  await db.session.deleteMany({
    where: { userId, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
  });
}
