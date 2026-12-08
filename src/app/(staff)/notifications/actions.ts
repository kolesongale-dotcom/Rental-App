"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getStaffContext } from "@/lib/auth/session";
import { staffInbox, staffOpen, staffReadAll, staffUnread } from "@/server/inbox";

/** The bell (D-084). Each reads only the signed-in person's own notices. */

export async function loadNoticesAction() {
  const ctx = await getStaffContext();
  if (!ctx) return { unread: 0, items: [] };
  return staffInbox(ctx);
}

export async function unreadNoticesAction() {
  const ctx = await getStaffContext();
  return ctx ? staffUnread(ctx) : 0;
}

export async function openNoticeAction(id: string) {
  const ctx = await getStaffContext();
  if (!ctx) return null;
  return staffOpen(ctx, z.string().min(1).max(50).parse(id));
}

export async function readAllNoticesAction() {
  const ctx = await getStaffContext();
  if (!ctx) return;
  await staffReadAll(ctx);
  revalidatePath("/notifications");
}
