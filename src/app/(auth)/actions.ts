"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requestMeta } from "@/lib/request";
import { destroyCurrentSession, getStaffContext } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { canSendNow } from "@/lib/mail";
import { acceptInvitation, login, requestPasswordReset, resetPassword } from "@/server/auth";
import { emailSchema, fieldErrors, newPasswordSchema, type FormState } from "@/server/validation";

function safeNext(value: unknown) {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\")
    ? value
    : "/";
}

const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password.").max(200),
  remember: z.literal("on").optional(),
  next: z.string().max(500).optional(),
});

export async function loginAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = loginSchema.safeParse(Object.fromEntries(formData));
  const email = String(formData.get("email") ?? "");
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values: { email } };
  const { ip, userAgent } = await requestMeta();
  const result = await login({
    email: parsed.data.email,
    password: parsed.data.password,
    remember: parsed.data.remember === "on",
    ip,
    userAgent,
  });
  if (!result.ok) {
    const minutes = Math.max(1, Math.ceil((result.retryAfterSeconds ?? 60) / 60));
    const message =
      result.reason === "invalid"
        ? "Email or password is incorrect."
        : `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
    return { errors: { email: message }, values: { email } };
  }
  redirect(safeNext(parsed.data.next));
}

export async function logoutAction() {
  const ctx = await getStaffContext();
  if (ctx) {
    const { ip } = await requestMeta();
    await audit({ action: "auth.logout", actorId: ctx.userId, companyId: ctx.companyId, ip });
  }
  await destroyCurrentSession();
  redirect("/login");
}

export async function forgotPasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = z.object({ email: emailSchema }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values: { email: String(formData.get("email") ?? "") } };
  // The same for every address, so it says nothing about who has an account.
  if (!(await canSendNow())) return { errors: { email: "Email isn't working right now, so we can't send a link. Ask an owner or admin for help." } };
  const { ip } = await requestMeta();
  const { throttled } = await requestPasswordReset(parsed.data.email, ip);
  if (throttled) return { errors: { email: "Too many requests. Please wait a while and try again." } };
  return { ok: true, message: "If an account exists for that email, we sent a password reset link." };
}

export async function resetPasswordAction(token: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = newPasswordSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { ip } = await requestMeta();
  const ok = await resetPassword(z.string().max(100).parse(token), parsed.data.password, ip);
  if (!ok) return { errors: { form: "This reset link is invalid or has expired. Request a new one." } };
  redirect("/login?status=reset");
}

const acceptSchema = z
  .object({ name: z.string().trim().min(1, "Enter your name.").max(100) })
  .and(newPasswordSchema);

export async function acceptInvitationAction(token: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = acceptSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values: { name: String(formData.get("name") ?? "") } };
  const { ip, userAgent } = await requestMeta();
  const ok = await acceptInvitation(z.string().max(100).parse(token), {
    name: parsed.data.name,
    password: parsed.data.password,
    ip,
    userAgent,
  });
  if (!ok) return { errors: { form: "This invitation is invalid or has expired. Ask for a new one." } };
  redirect("/");
}
