import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { isProduction } from "@/lib/env";
import { hashToken, newToken } from "./tokens";

/**
 * Tenant portal sessions (DECISIONS D-002, D-060). Separate table and cookie
 * from staff; the cookie is only sent to /portal, so a tenant session can
 * never reach staff pages or APIs, and a staff session never opens the portal.
 */
export const TENANT_COOKIE = "rp_tenant";
export const TENANT_COOKIE_PATH = "/portal";
const SHORT_MS = 12 * 60 * 60 * 1000;
const REMEMBER_MS = 30 * 24 * 60 * 60 * 1000;
const TOUCH_EVERY_MS = 5 * 60 * 1000;

export type TenantContext = {
  sessionId: string;
  accountId: string;
  tenantId: string;
  companyId: string;
  name: string;
  firstName: string;
  email: string;
  companyName: string;
};

export async function createTenantSession(accountId: string, opts: { remember: boolean; ip?: string | null; userAgent?: string | null }) {
  const token = newToken();
  const expiresAt = new Date(Date.now() + (opts.remember ? REMEMBER_MS : SHORT_MS));
  await db.tenantSession.create({ data: { tokenHash: hashToken(token), accountId, expiresAt, ip: opts.ip ?? null, userAgent: opts.userAgent ?? null } });
  (await cookies()).set(TENANT_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction(),
    path: TENANT_COOKIE_PATH,
    ...(opts.remember ? { expires: expiresAt } : {}),
  });
}

export async function tenantContextFromToken(token: string | undefined | null): Promise<TenantContext | null> {
  if (!token) return null;
  const s = await db.tenantSession.findUnique({
    where: { tokenHash: hashToken(token) },
    include: {
      account: {
        include: {
          tenant: { select: { id: true, firstName: true, lastName: true, deletedAt: true } },
          company: { select: { name: true } },
        },
      },
    },
  });
  if (!s || s.expiresAt.getTime() <= Date.now()) return null;
  const a = s.account;
  if (a.status !== "active" || a.tenant.deletedAt) return null;
  if (Date.now() - s.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
    await db.tenantSession.update({ where: { id: s.id }, data: { lastSeenAt: new Date() } }).catch(() => {});
  }
  return {
    sessionId: s.id,
    accountId: a.id,
    tenantId: a.tenant.id,
    companyId: a.companyId,
    name: `${a.tenant.firstName} ${a.tenant.lastName}`,
    firstName: a.tenant.firstName,
    email: a.email,
    companyName: a.company.name,
  };
}

export const getTenantContext = cache(async (): Promise<TenantContext | null> => tenantContextFromToken((await cookies()).get(TENANT_COOKIE)?.value));

export async function requireTenant(): Promise<TenantContext> {
  const t = await getTenantContext();
  if (!t) redirect("/portal/login");
  return t;
}

export async function destroyTenantSession() {
  const jar = await cookies();
  const token = jar.get(TENANT_COOKIE)?.value;
  if (token) await db.tenantSession.deleteMany({ where: { tokenHash: hashToken(token) } });
  jar.delete({ name: TENANT_COOKIE, path: TENANT_COOKIE_PATH });
}
