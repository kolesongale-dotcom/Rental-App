import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { burnPasswordCheck, hashPassword, verifyPassword } from "@/lib/auth/password";
import { hit } from "@/lib/auth/rate-limit";
import { createTenantSession } from "@/lib/auth/tenant-session";
import { hashToken, newToken } from "@/lib/auth/tokens";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { reallySent, sendMail } from "@/lib/mail";
import { resetEmail, tenantInviteEmail } from "@/lib/mail/templates";
import { authorize } from "@/lib/permissions/authorize";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import { ValidationError } from "../errors";

/** Tenant portal accounts: invited by staff, then signed in with email + password (adapted from OpenKOS tenant invites, Apache-2.0). */

export const PORTAL_INVITE_DAYS = 7;
export const PORTAL_RESET_MINUTES = 60;
const LOCK_AFTER = 10;
const LOCK_MINUTES = 15;

// ───────────────────────── Staff side ─────────────────────────

async function scopedTenant(ctx: StaffContext, tenantId: string) {
  const t = await scopedDb(ctx).tenant.findFirst({
    where: { id: tenantId, deletedAt: null },
    select: { id: true, firstName: true, lastName: true, email: true, portalAccount: { select: { id: true, status: true, email: true, activatedAt: true, lastLoginAt: true, invitedAt: true } } },
  });
  if (!t) throw new NotFoundError();
  return t;
}

export async function portalAccess(ctx: StaffContext, tenantId: string) {
  const t = await scopedTenant(ctx, tenantId);
  const a = t.portalAccount;
  // The latest invite's email (a few seconds' slack: the two times come from different clocks).
  const mail = a?.status === "invited" ? await db.outboundEmail.findFirst({ where: { to: a.email, template: "tenant_portal_invite", createdAt: { gte: new Date(a.invitedAt.getTime() - 5_000) } }, orderBy: { createdAt: "desc" }, select: { status: true, driver: true } }) : null;
  const inviteFailed = !!mail && (mail.status === "failed" || mail.driver === "log");
  return a
    ? { inviteFailed, status: a.status, email: a.email, invitedAt: a.invitedAt.toISOString(), activatedAt: a.activatedAt?.toISOString() ?? null, lastLoginAt: a.lastLoginAt?.toISOString() ?? null }
    : { inviteFailed, status: "none" as const, email: t.email, invitedAt: null, activatedAt: null, lastLoginAt: null };
}

export type PortalAccess = Awaited<ReturnType<typeof portalAccess>>;

/**
 * Send (or re-send) a portal invite to the tenant's email. Re-inviting an
 * active account is refused; a disabled one is turned back on as invited.
 */
export async function inviteToPortal(ctx: StaffContext, tenantId: string, ip?: string) {
  authorize(ctx, "tenants.invite");
  const t = await scopedTenant(ctx, tenantId);
  const email = t.email?.trim().toLowerCase();
  if (!email) throw new ValidationError("Add an email address to this tenant first.");
  if (t.portalAccount?.status === "active") throw new ValidationError("This tenant already uses the portal.");
  const clash = await db.tenantAccount.findUnique({ where: { email }, select: { tenantId: true } });
  if (clash && clash.tenantId !== t.id) throw new ValidationError("Another tenant's portal account already uses this email.");
  const company = await db.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select: { name: true } });
  const token = newToken();
  const account = await db.$transaction(async (tx) => {
    const a = await tx.tenantAccount.upsert({
      where: { tenantId: t.id },
      create: { companyId: ctx.companyId, tenantId: t.id, email, invitedById: ctx.userId },
      update: { email, status: "invited", passwordHash: null, invitedAt: new Date(), invitedById: ctx.userId, failedLoginCount: 0, lockedUntil: null },
      select: { id: true },
    });
    await tx.tenantToken.updateMany({ where: { accountId: a.id, usedAt: null }, data: { usedAt: new Date() } });
    await tx.tenantToken.create({ data: { accountId: a.id, kind: "invite", tokenHash: hashToken(token), expiresAt: new Date(Date.now() + PORTAL_INVITE_DAYS * 86_400_000) } });
    await tx.tenantSession.deleteMany({ where: { accountId: a.id } });
    return a;
  });
  const ok = await sendMail(
    tenantInviteEmail({ to: email, name: t.firstName, companyName: company.name, url: `${env().APP_URL}/portal/accept/${token}`, days: PORTAL_INVITE_DAYS }),
  );
  const sent = reallySent(ok);
  await audit({ action: "tenants.portal_invite", actorId: ctx.userId, companyId: ctx.companyId, targetType: "tenant", targetId: t.id, meta: { email, accountId: account.id, sent }, ip });
  return { email, sent };
}

/** Turn portal access off: signs the tenant out everywhere and voids open links. */
export async function disablePortal(ctx: StaffContext, tenantId: string, ip?: string) {
  authorize(ctx, "tenants.invite");
  const t = await scopedTenant(ctx, tenantId);
  if (!t.portalAccount || t.portalAccount.status === "disabled") throw new ValidationError("This tenant has no portal access to turn off.");
  const id = t.portalAccount.id;
  await db.$transaction([
    db.tenantAccount.update({ where: { id }, data: { status: "disabled" } }),
    db.tenantSession.deleteMany({ where: { accountId: id } }),
    db.tenantToken.updateMany({ where: { accountId: id, usedAt: null }, data: { usedAt: new Date() } }),
  ]);
  await audit({ action: "tenants.portal_disable", actorId: ctx.userId, companyId: ctx.companyId, targetType: "tenant", targetId: t.id, ip });
}

// ───────────────────────── Tenant side ─────────────────────────

export const portalEmail = z.string().trim().toLowerCase().email("Enter a valid email address.").max(200);

export type PortalLoginResult = { ok: true } | { ok: false; reason: "invalid" | "throttled" | "locked"; retryAfterSeconds?: number };

export async function portalLogin(input: { email: string; password: string; remember: boolean; ip: string; userAgent: string | null }): Promise<PortalLoginResult> {
  const email = portalEmail.parse(input.email);
  const ipLimit = await hit(`portal-login:ip:${input.ip}`, 30, 15 * 60);
  const emailLimit = await hit(`portal-login:email:${email}`, 10, 15 * 60);
  if (!ipLimit.ok || !emailLimit.ok) return { ok: false, reason: "throttled", retryAfterSeconds: Math.max(ipLimit.retryAfterSeconds, emailLimit.retryAfterSeconds) };
  const a = await db.tenantAccount.findUnique({ where: { email }, include: { tenant: { select: { deletedAt: true } } } });
  if (!a || a.status !== "active" || !a.passwordHash || a.tenant.deletedAt) {
    await burnPasswordCheck(input.password);
    await audit({ action: "portal.login_failed", ip: input.ip, meta: { email } });
    return { ok: false, reason: "invalid" };
  }
  if (a.lockedUntil && a.lockedUntil.getTime() > Date.now()) return { ok: false, reason: "locked", retryAfterSeconds: Math.ceil((a.lockedUntil.getTime() - Date.now()) / 1000) };
  if (!(await verifyPassword(a.passwordHash, input.password))) {
    const failures = a.failedLoginCount + 1;
    await db.tenantAccount.update({ where: { id: a.id }, data: { failedLoginCount: failures, lockedUntil: failures >= LOCK_AFTER ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null } });
    await audit({ action: "portal.login_failed", companyId: a.companyId, targetType: "tenant", targetId: a.tenantId, ip: input.ip });
    return { ok: false, reason: "invalid" };
  }
  await db.tenantAccount.update({ where: { id: a.id }, data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() } });
  await createTenantSession(a.id, { remember: input.remember, ip: input.ip, userAgent: input.userAgent });
  await audit({ action: "portal.login", companyId: a.companyId, targetType: "tenant", targetId: a.tenantId, ip: input.ip });
  return { ok: true };
}

/** Who a one-time link is for (to greet them on the page), or null if it's used, expired or unknown. */
export async function portalTokenInfo(token: string, kind: "invite" | "reset") {
  const t = await db.tenantToken.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { account: { select: { email: true, status: true, tenant: { select: { firstName: true } }, company: { select: { name: true } } } } },
  });
  if (!t || t.kind !== kind || t.usedAt || t.expiresAt.getTime() <= Date.now() || t.account.status === "disabled") return null;
  return { email: t.account.email, firstName: t.account.tenant.firstName, companyName: t.account.company.name };
}

/** Set the password from an invite or reset link; the link works once. Signs the tenant in. */
export async function redeemPortalToken(token: string, kind: "invite" | "reset", password: string, meta: { ip: string; userAgent: string | null }) {
  const passwordHash = await hashPassword(password);
  const account = await db.$transaction(async (tx) => {
    const t = await tx.tenantToken.findUnique({ where: { tokenHash: hashToken(token) }, include: { account: true } });
    if (!t || t.kind !== kind || t.usedAt || t.expiresAt.getTime() <= Date.now() || t.account.status === "disabled") return null;
    const claimed = await tx.tenantToken.updateMany({ where: { id: t.id, usedAt: null }, data: { usedAt: new Date() } });
    if (!claimed.count) return null;
    await tx.tenantSession.deleteMany({ where: { accountId: t.accountId } });
    return tx.tenantAccount.update({
      where: { id: t.accountId },
      data: { passwordHash, status: "active", activatedAt: t.account.activatedAt ?? new Date(), failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
    });
  });
  if (!account) return false;
  await createTenantSession(account.id, { remember: false, ip: meta.ip, userAgent: meta.userAgent });
  await audit({ action: kind === "invite" ? "portal.activated" : "portal.password_reset", companyId: account.companyId, targetType: "tenant", targetId: account.tenantId, ip: meta.ip });
  return true;
}

export async function requestPortalReset(rawEmail: string, ip: string): Promise<{ throttled: boolean }> {
  const email = portalEmail.parse(rawEmail);
  const ipLimit = await hit(`portal-reset:ip:${ip}`, 10, 60 * 60);
  const emailLimit = await hit(`portal-reset:email:${email}`, 3, 60 * 60);
  if (!ipLimit.ok || !emailLimit.ok) return { throttled: true };
  const a = await db.tenantAccount.findUnique({ where: { email }, include: { tenant: { select: { firstName: true } } } });
  if (!a || a.status !== "active") return { throttled: false }; // same answer either way: no account fishing
  const token = newToken();
  await db.$transaction([
    db.tenantToken.updateMany({ where: { accountId: a.id, kind: "reset", usedAt: null }, data: { usedAt: new Date() } }),
    db.tenantToken.create({ data: { accountId: a.id, kind: "reset", tokenHash: hashToken(token), expiresAt: new Date(Date.now() + PORTAL_RESET_MINUTES * 60_000) } }),
  ]);
  await sendMail(resetEmail({ to: a.email, name: a.tenant.firstName, url: `${env().APP_URL}/portal/reset/${token}`, minutes: PORTAL_RESET_MINUTES }));
  await audit({ action: "portal.reset_requested", companyId: a.companyId, targetType: "tenant", targetId: a.tenantId, ip });
  return { throttled: false };
}
