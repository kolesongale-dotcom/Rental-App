"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getStaffContext, revokeUserSessions } from "@/lib/auth/session";
import { requestMeta } from "@/lib/request";
import { changePassword } from "@/server/auth";
import { fieldErrors, newPasswordSchema, type FormState } from "@/server/validation";

const profileSchema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(100),
  phone: z
    .string()
    .trim()
    .max(30)
    .regex(/^[0-9()+\-.\s]*$/, "Use digits, spaces, dashes or parentheses."),
});

export async function updateProfileAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const ctx = await getStaffContext();
  if (!ctx) return { errors: { form: "Please sign in." } };
  const parsed = profileSchema.safeParse({ name: fd.get("name") ?? "", phone: fd.get("phone") ?? "" });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  await db.user.update({ where: { id: ctx.userId }, data: { name: parsed.data.name, phone: parsed.data.phone || null } });
  revalidatePath("/", "layout");
  return { ok: true, message: "Profile saved." };
}

const passwordForm = z.object({ current_password: z.string().min(1, "Enter your current password.").max(200) }).and(newPasswordSchema);

export async function changePasswordAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const ctx = await getStaffContext();
  if (!ctx) return { errors: { form: "Please sign in." } };
  const parsed = passwordForm.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { ip } = await requestMeta();
  const ok = await changePassword(ctx.userId, ctx.sessionId, parsed.data.current_password, parsed.data.password, ip);
  if (!ok) return { errors: { current_password: "The current password is incorrect." } };
  return { ok: true, message: "Password updated. Other devices were signed out." };
}

export async function signOutOtherSessionsAction(): Promise<FormState> {
  const ctx = await getStaffContext();
  if (!ctx) return { errors: { form: "Please sign in." } };
  await revokeUserSessions(ctx.userId, ctx.sessionId);
  const { ip } = await requestMeta();
  await audit({ action: "auth.sessions_revoked", actorId: ctx.userId, companyId: ctx.companyId, ip });
  revalidatePath("/me/security");
  return { ok: true, message: "Signed out of all other devices." };
}

const NOTICES = ["new_booking", "guest_message", "tenant_payment", "repair_request"] as const;

/** My Account → Notifications (D-076): which staff emails this person gets. */
export async function updateNotificationsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const ctx = await getStaffContext();
  if (!ctx) return { errors: { form: "Please sign in." } };
  const on = NOTICES.filter((k) => fd.get(k) === "on");
  await db.user.update({ where: { id: ctx.userId }, data: { emailNotices: on } });
  const { ip } = await requestMeta();
  await audit({ action: "me.notifications", actorId: ctx.userId, companyId: ctx.companyId, meta: { on }, ip });
  revalidatePath("/me/notifications");
  return { ok: true, message: "Saved." };
}
