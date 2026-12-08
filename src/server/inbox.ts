import "server-only";
import { db } from "@/lib/db";
import type { TenantContext } from "@/lib/auth/tenant-session";
import type { StaffContext } from "@/lib/permissions/context";

/** Reading notices (D-084): each person sees only their own, and marks them read. */

const VIEW = { id: true, kind: true, title: true, body: true, href: true, readAt: true, createdAt: true } as const;
type Row = { id: string; kind: string; title: string; body: string; href: string | null; readAt: Date | null; createdAt: Date };
const shape = (r: Row) => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, href: r.href, read: !!r.readAt, createdAt: r.createdAt.toISOString() });
export type NoticeView = ReturnType<typeof shape>;

/** Paths a notice may open: inside the app only. */
const safeHref = (h: string | null) => (h && h.startsWith("/") && !h.startsWith("//") ? h : null);

export async function staffInbox(ctx: StaffContext, take = 20) {
  const where = { userId: ctx.userId, companyId: ctx.companyId };
  const [items, unread] = await Promise.all([
    db.notification.findMany({ where, orderBy: { createdAt: "desc" }, take, select: VIEW }),
    db.notification.count({ where: { ...where, readAt: null } }),
  ]);
  return { unread, items: items.map((r) => ({ ...shape(r), href: safeHref(r.href) })) };
}

export const staffUnread = (ctx: StaffContext) => db.notification.count({ where: { userId: ctx.userId, companyId: ctx.companyId, readAt: null } });

/** Mark one read; returns where it leads. */
export async function staffOpen(ctx: StaffContext, id: string) {
  const n = await db.notification.findFirst({ where: { id, userId: ctx.userId, companyId: ctx.companyId }, select: { href: true, readAt: true } });
  if (!n) return null;
  if (!n.readAt) await db.notification.update({ where: { id }, data: { readAt: new Date() } });
  return safeHref(n.href);
}

export async function staffReadAll(ctx: StaffContext) {
  await db.notification.updateMany({ where: { userId: ctx.userId, companyId: ctx.companyId, readAt: null }, data: { readAt: new Date() } });
}

export async function tenantInbox(t: TenantContext, take = 100) {
  const where = { tenantId: t.tenantId, companyId: t.companyId };
  const [items, unread] = await Promise.all([
    db.notification.findMany({ where, orderBy: { createdAt: "desc" }, take, select: VIEW }),
    db.notification.count({ where: { ...where, readAt: null } }),
  ]);
  return { unread, items: items.map((r) => ({ ...shape(r), href: safeHref(r.href) })) };
}

export const tenantUnread = (t: TenantContext) => db.notification.count({ where: { tenantId: t.tenantId, companyId: t.companyId, readAt: null } });

export async function tenantReadAll(t: TenantContext) {
  await db.notification.updateMany({ where: { tenantId: t.tenantId, companyId: t.companyId, readAt: null }, data: { readAt: new Date() } });
}

/** What we've emailed a guest about their stay, newest first (shown on the trip page). */
export async function tripNotices(reservationId: string) {
  const rows = await db.notification.findMany({ where: { reservationId, audience: "guest" }, orderBy: { createdAt: "desc" }, take: 50, select: VIEW });
  return rows.map(shape);
}
