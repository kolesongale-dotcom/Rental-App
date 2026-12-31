import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { authorize } from "@/lib/permissions/authorize";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import { db } from "@/lib/db";
import { reallySent } from "@/lib/mail";
import { fromDb } from "@/lib/dates";
import { isActiveStatus, type ReservationStatusValue } from "@/lib/stays/reservation";
import { companyToday } from "../company";
import { ValidationError } from "../errors";
import { guestInput, sendStatusEmail } from "./booking";
import { listParams, optText, pageSlice } from "./common";

/** Guests and the guest↔host message threads (adapted from Openfront Rental's guests and inbox, MIT). */

export const GUEST_VIEWS = ["all", "upcoming", "returning"] as const;

export async function guestTable(ctx: StaffContext, sp: Record<string, string | string[] | undefined>) {
  authorize(ctx, "guests.view");
  const p = listParams(sp, GUEST_VIEWS, "all");
  const today = await companyToday(ctx.companyId);
  const guests = await scopedDb(ctx).guest.findMany({
    where: { deletedAt: null },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      createdAt: true,
      reservations: { select: { id: true, status: true, checkIn: true, checkOut: true, totalCents: true, listing: { select: { title: true } } }, orderBy: { checkIn: "desc" } },
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
  // A user limited to some properties sees only stays there.
  const visible = new Set((await scopedDb(ctx).reservation.findMany({ where: { guestId: { in: guests.map((g) => g.id) } }, select: { id: true } })).map((r) => r.id));
  const rows = guests.map((g) => {
    const stays = g.reservations.filter((r) => visible.has(r.id));
    const kept = stays.filter((r) => r.status !== "cancelled" && r.status !== "declined");
    const next = [...kept].reverse().find((r) => isActiveStatus(r.status as ReservationStatusValue) && fromDb(r.checkOut) >= today);
    return {
      id: g.id,
      name: `${g.firstName} ${g.lastName}`,
      email: g.email,
      phone: g.phone,
      stays: kept.length,
      spentCents: kept.reduce((a, r) => a + r.totalCents, 0),
      last: kept[0] ? { checkIn: fromDb(kept[0].checkIn), title: kept[0].listing.title } : null,
      next: next ? { checkIn: fromDb(next.checkIn), title: next.listing.title } : null,
    };
  });
  const inView = (r: (typeof rows)[number], v: (typeof GUEST_VIEWS)[number]) => (v === "all" ? true : v === "upcoming" ? !!r.next : r.stays >= 2);
  const q = p.q.toLowerCase();
  const matching = rows.filter((r) => inView(r, p.view) && (!q || `${r.name} ${r.email} ${r.phone ?? ""}`.toLowerCase().includes(q)));
  return {
    ...p,
    page: pageSlice(matching, p.page),
    matching: matching.length,
    total: rows.length,
    counts: Object.fromEntries(GUEST_VIEWS.map((v) => [v, rows.filter((r) => inView(r, v)).length])) as Record<(typeof GUEST_VIEWS)[number], number>,
  };
}

export async function getGuest(ctx: StaffContext, id: string) {
  authorize(ctx, "guests.view");
  const g = await scopedDb(ctx).guest.findFirst({ where: { id, deletedAt: null } });
  if (!g) throw new NotFoundError();
  const stays = await scopedDb(ctx).reservation.findMany({
    where: { guestId: id },
    select: { id: true, confirmationCode: true, status: true, checkIn: true, checkOut: true, nights: true, totalCents: true, paidCents: true, listing: { select: { title: true } }, property: { select: { name: true } } },
    orderBy: { checkIn: "desc" },
  });
  return {
    ...g,
    name: `${g.firstName} ${g.lastName}`,
    stays: stays.map((s) => ({ ...s, status: s.status as ReservationStatusValue, checkIn: fromDb(s.checkIn), checkOut: fromDb(s.checkOut) })),
  };
}

export const guestEditInput = guestInput.extend({ notes: optText(2000) });

export async function updateGuest(ctx: StaffContext, id: string, input: z.input<typeof guestEditInput>, ip?: string) {
  authorize(ctx, "guests.manage");
  const d = guestEditInput.parse(input);
  const g = await scopedDb(ctx).guest.findFirst({ where: { id, deletedAt: null }, select: { id: true, email: true } });
  if (!g) throw new NotFoundError();
  if (d.email !== g.email && (await db.guest.findUnique({ where: { companyId_email: { companyId: ctx.companyId, email: d.email } }, select: { id: true } })))
    throw new ValidationError("Another guest already uses this email.", "email");
  await scopedDb(ctx).guest.update({ where: { id }, data: d });
  await audit({ action: "guest.update", actorId: ctx.userId, companyId: ctx.companyId, targetType: "Guest", targetId: id, meta: { emailChanged: d.email !== g.email }, ip });
}

// ───────────────────────── Messages ─────────────────────────

export const MESSAGE_VIEWS = ["all", "unread"] as const;

export async function conversationTable(ctx: StaffContext, sp: Record<string, string | string[] | undefined>, propertyId?: string | null) {
  authorize(ctx, "messages.view", { propertyId });
  const p = listParams(sp, MESSAGE_VIEWS, "all");
  const convs = await scopedDb(ctx).conversation.findMany({
    where: { lastMessageAt: { not: null }, ...(propertyId ? { propertyId } : {}) },
    select: {
      id: true,
      lastMessageAt: true,
      staffReadAt: true,
      guest: { select: { firstName: true, lastName: true } },
      reservation: { select: { id: true, confirmationCode: true, checkIn: true, checkOut: true, status: true, listing: { select: { title: true } } } },
      messages: { orderBy: { createdAt: "desc" }, take: 1, select: { body: true, direction: true } },
    },
    orderBy: { lastMessageAt: "desc" },
  });
  const rows = convs.map((c) => ({
    id: c.id,
    guest: `${c.guest.firstName} ${c.guest.lastName}`,
    reservation: { ...c.reservation, checkIn: fromDb(c.reservation.checkIn), checkOut: fromDb(c.reservation.checkOut) },
    lastMessageAt: c.lastMessageAt!,
    last: c.messages[0] ?? null,
    unread: !c.staffReadAt || c.staffReadAt < c.lastMessageAt!,
  }));
  const q = p.q.toLowerCase();
  const matching = rows.filter((r) => (p.view === "all" || r.unread) && (!q || `${r.guest} ${r.reservation.confirmationCode} ${r.reservation.listing.title} ${r.last?.body ?? ""}`.toLowerCase().includes(q)));
  return { ...p, page: pageSlice(matching, p.page), matching: matching.length, total: rows.length, counts: { all: rows.length, unread: rows.filter((r) => r.unread).length } };
}

export async function getConversation(ctx: StaffContext, id: string) {
  authorize(ctx, "messages.view");
  const c = await scopedDb(ctx).conversation.findFirst({
    where: { id },
    include: {
      guest: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
      reservation: { select: { id: true, confirmationCode: true, checkIn: true, checkOut: true, status: true, adults: true, children: true, pets: true, listing: { select: { title: true } } } },
      messages: { orderBy: { createdAt: "asc" }, take: 500 },
    },
  });
  if (!c) throw new NotFoundError();
  await markRead(ctx, c.id);
  const senders = [...new Set(c.messages.map((m) => m.senderUserId).filter(Boolean) as string[])];
  const users = senders.length ? await db.user.findMany({ where: { id: { in: senders } }, select: { id: true, name: true } }) : [];
  return {
    id: c.id,
    guest: { ...c.guest, name: `${c.guest.firstName} ${c.guest.lastName}` },
    reservation: { ...c.reservation, status: c.reservation.status as ReservationStatusValue, checkIn: fromDb(c.reservation.checkIn), checkOut: fromDb(c.reservation.checkOut) },
    messages: c.messages.map((m) => ({ id: m.id, direction: m.direction, body: m.body, createdAt: m.createdAt, sender: m.direction === "from_guest" ? `${c.guest.firstName} ${c.guest.lastName}` : (users.find((u) => u.id === m.senderUserId)?.name ?? "Host") })),
  };
}

/** Viewing a thread marks it read for staff. */
export async function markRead(ctx: StaffContext, conversationId: string) {
  await scopedDb(ctx).conversation.updateMany({ where: { id: conversationId }, data: { staffReadAt: new Date() } });
}

export const messageInput = z.object({ body: z.string().trim().min(1, "Write a message.").max(4000, "Keep it under 4,000 characters.") });

export async function sendHostMessage(ctx: StaffContext, conversationId: string, input: z.input<typeof messageInput>, ip?: string) {
  const d = messageInput.parse(input);
  const c = await scopedDb(ctx).conversation.findFirst({ where: { id: conversationId }, select: { id: true, propertyId: true, reservationId: true } });
  if (!c) throw new NotFoundError();
  authorize(ctx, "messages.manage", { propertyId: c.propertyId });
  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.message.create({ data: { conversationId: c.id, direction: "from_host", senderUserId: ctx.userId, body: d.body } });
    await tx.conversation.update({ where: { id: c.id }, data: { lastMessageAt: now, staffReadAt: now } });
    await audit({ action: "message.send", actorId: ctx.userId, companyId: ctx.companyId, targetType: "Conversation", targetId: c.id, propertyId: c.propertyId, ip }, tx);
  });
  return { emailed: reallySent(await sendStatusEmail(c.reservationId, "host_message").catch(() => false)) };
}

export async function unreadCount(ctx: StaffContext) {
  if (!ctx.permissions.has("messages.view")) return 0;
  const convs = await scopedDb(ctx).conversation.findMany({ where: { lastMessageAt: { not: null } }, select: { lastMessageAt: true, staffReadAt: true } });
  return convs.filter((c) => !c.staffReadAt || c.staffReadAt < c.lastMessageAt!).length;
}
