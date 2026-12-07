import "server-only";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { audit } from "@/lib/audit";
import { hit, clear } from "@/lib/auth/rate-limit";
import { burnPasswordCheck, hashPassword, verifyPassword } from "@/lib/auth/password";
import { hashToken, newToken } from "@/lib/auth/tokens";
import { createStaffSession, revokeUserSessions } from "@/lib/auth/session";
import { sendMail } from "@/lib/mail";
import { resetEmail } from "@/lib/mail/templates";

const LOCK_AFTER_FAILURES = 10;
const LOCK_MINUTES = 15;
export const RESET_MINUTES = 60;
export const INVITE_DAYS = 7;

export type LoginResult =
  | { ok: true }
  | { ok: false; reason: "invalid" | "throttled" | "locked"; retryAfterSeconds?: number };

export async function login(input: {
  email: string;
  password: string;
  remember: boolean;
  ip: string;
  userAgent: string | null;
}): Promise<LoginResult> {
  const ipLimit = await hit(`login:ip:${input.ip}`, 30, 15 * 60);
  const emailLimit = await hit(`login:email:${input.email}`, 10, 15 * 60);
  if (!ipLimit.ok || !emailLimit.ok) {
    await audit({ action: "auth.login_throttled", ip: input.ip, meta: { email: input.email } });
    return {
      ok: false,
      reason: "throttled",
      retryAfterSeconds: Math.max(ipLimit.retryAfterSeconds, emailLimit.retryAfterSeconds),
    };
  }

  const user = await db.user.findUnique({
    where: { email: input.email },
    include: { memberships: { take: 1, select: { companyId: true } } },
  });
  if (!user || !user.passwordHash || user.status !== "active") {
    await burnPasswordCheck(input.password);
    await audit({ action: "auth.login_failed", ip: input.ip, meta: { email: input.email } });
    return { ok: false, reason: "invalid" };
  }
  const companyId = user.memberships[0]?.companyId ?? null;
  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    return {
      ok: false,
      reason: "locked",
      retryAfterSeconds: Math.ceil((user.lockedUntil.getTime() - Date.now()) / 1000),
    };
  }

  const valid = await verifyPassword(user.passwordHash, input.password);
  if (!valid) {
    const failures = user.failedLoginCount + 1;
    const lock = failures >= LOCK_AFTER_FAILURES;
    await db.user.update({
      where: { id: user.id },
      data: {
        failedLoginCount: lock ? 0 : failures,
        lockedUntil: lock ? new Date(Date.now() + LOCK_MINUTES * 60_000) : user.lockedUntil,
      },
    });
    await audit({
      action: lock ? "auth.locked" : "auth.login_failed",
      actorId: user.id,
      companyId,
      ip: input.ip,
    });
    return { ok: false, reason: "invalid" };
  }

  await db.user.update({
    where: { id: user.id },
    data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
  });
  await clear(`login:email:${input.email}`);
  await createStaffSession(user.id, { remember: input.remember, ip: input.ip, userAgent: input.userAgent });
  await audit({ action: "auth.login", actorId: user.id, companyId, ip: input.ip });
  return { ok: true };
}

/** Always resolves the same way so callers cannot probe which emails exist. */
export async function requestPasswordReset(email: string, ip: string): Promise<{ throttled: boolean }> {
  const ipLimit = await hit(`reset:ip:${ip}`, 10, 60 * 60);
  const emailLimit = await hit(`reset:email:${email}`, 3, 60 * 60);
  if (!ipLimit.ok || !emailLimit.ok) return { throttled: true };

  const user = await db.user.findUnique({ where: { email } });
  if (!user || user.status !== "active") return { throttled: false };

  const token = newToken();
  await db.$transaction([
    db.passwordReset.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } }),
    db.passwordReset.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + RESET_MINUTES * 60_000),
      },
    }),
  ]);
  await sendMail(
    resetEmail({
      to: user.email,
      name: user.name,
      url: `${env().APP_URL}/reset-password/${token}`,
      minutes: RESET_MINUTES,
    }),
  );
  await audit({ action: "auth.reset_requested", actorId: user.id, ip });
  return { throttled: false };
}

export async function findValidReset(token: string) {
  const row = await db.passwordReset.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  });
  if (!row || row.usedAt || row.expiresAt.getTime() <= Date.now() || row.user.status !== "active") return null;
  return row;
}

export async function resetPassword(token: string, password: string, ip: string): Promise<boolean> {
  const row = await findValidReset(token);
  if (!row) return false;
  const passwordHash = await hashPassword(password);
  // Mark used first, conditionally, so a token cannot be used twice in a race.
  const used = await db.passwordReset.updateMany({
    where: { id: row.id, usedAt: null },
    data: { usedAt: new Date() },
  });
  if (used.count !== 1) return false;
  await db.user.update({
    where: { id: row.userId },
    data: { passwordHash, failedLoginCount: 0, lockedUntil: null },
  });
  await revokeUserSessions(row.userId);
  await audit({ action: "auth.password_reset", actorId: row.userId, ip });
  return true;
}

export async function findValidInvitation(token: string) {
  const row = await db.invitation.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true, company: { select: { name: true } } },
  });
  if (!row || row.acceptedAt || row.revokedAt || row.expiresAt.getTime() <= Date.now()) return null;
  if (row.user.status !== "invited") return null;
  return row;
}

export async function acceptInvitation(
  token: string,
  input: { name: string; password: string; ip: string; userAgent: string | null },
): Promise<boolean> {
  const row = await findValidInvitation(token);
  if (!row) return false;
  const passwordHash = await hashPassword(input.password);
  const accepted = await db.invitation.updateMany({
    where: { id: row.id, acceptedAt: null, revokedAt: null },
    data: { acceptedAt: new Date() },
  });
  if (accepted.count !== 1) return false;
  await db.user.update({
    where: { id: row.userId },
    data: { name: input.name, passwordHash, status: "active", lastLoginAt: new Date() },
  });
  await createStaffSession(row.userId, { remember: false, ip: input.ip, userAgent: input.userAgent });
  await audit({ action: "auth.invite_accepted", actorId: row.userId, companyId: row.companyId, ip: input.ip });
  return true;
}

export async function changePassword(
  userId: string,
  sessionId: string,
  current: string,
  next: string,
  ip: string,
): Promise<boolean> {
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user?.passwordHash || !(await verifyPassword(user.passwordHash, current))) return false;
  await db.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(next) } });
  await revokeUserSessions(userId, sessionId);
  await audit({ action: "auth.password_changed", actorId: userId, ip });
  return true;
}
