"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requestMeta } from "@/lib/request";
import { destroyTenantSession, getTenantContext } from "@/lib/auth/tenant-session";
import { UnauthenticatedError } from "@/lib/permissions/context";
import { audit } from "@/lib/audit";
import { toFormState } from "@/server/action-result";
import { canSendNow } from "@/lib/mail";
import { portalLogin, requestPortalReset, redeemPortalToken } from "@/server/portal/auth";
import { openRequest, reportPayment } from "@/server/portal/data";
import { tenantReadAll } from "@/server/inbox";
import { emailSchema, fieldErrors, newPasswordSchema, type FormState } from "@/server/validation";

/** Tenant portal actions. They read only the tenant cookie; a staff session is never used here. */

const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password.").max(200),
  remember: z.literal("on").optional(),
});

export async function portalLoginAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = String(formData.get("email") ?? "");
  const parsed = loginSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values: { email } };
  const { ip, userAgent } = await requestMeta();
  const r = await portalLogin({ email: parsed.data.email, password: parsed.data.password, remember: parsed.data.remember === "on", ip, userAgent });
  if (!r.ok) {
    const minutes = Math.max(1, Math.ceil((r.retryAfterSeconds ?? 60) / 60));
    return { errors: { email: r.reason === "invalid" ? "Email or password is incorrect." : `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.` }, values: { email } };
  }
  redirect("/portal");
}

export async function portalLogoutAction() {
  const t = await getTenantContext();
  if (t) {
    const { ip } = await requestMeta();
    await audit({ action: "portal.logout", companyId: t.companyId, targetType: "tenant", targetId: t.tenantId, ip });
  }
  await destroyTenantSession();
  redirect("/portal/login");
}

export async function portalForgotAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = z.object({ email: emailSchema }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values: { email: String(formData.get("email") ?? "") } };
  // The same for every address, so it says nothing about who has an account.
  if (!(await canSendNow())) return { errors: { email: "Email isn't working right now, so we can't send a link. Please contact your landlord." } };
  const { ip } = await requestMeta();
  const { throttled } = await requestPortalReset(parsed.data.email, ip);
  if (throttled) return { errors: { email: "Too many requests. Please wait a while and try again." } };
  return { ok: true, message: "If you have a portal account with that email, we sent a link to choose a new password." };
}

export async function portalSetPasswordAction(kind: "invite" | "reset", token: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = newPasswordSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const meta = await requestMeta();
  const ok = await redeemPortalToken(z.string().max(100).parse(token), kind === "invite" ? "invite" : "reset", parsed.data.password, meta);
  if (!ok) return { errors: { form: "This link is invalid or has expired. Ask your landlord for a new invite, or request a new reset link." } };
  redirect("/portal");
}

async function tenantRun(message: string, fn: (t: NonNullable<Awaited<ReturnType<typeof getTenantContext>>>, ip: string) => Promise<string | void>): Promise<FormState> {
  try {
    const t = await getTenantContext();
    if (!t) throw new UnauthenticatedError();
    const { ip } = await requestMeta();
    const newId = await fn(t, ip);
    revalidatePath("/portal", "layout");
    return { ok: true, message, values: newId ? { id: newId } : undefined };
  } catch (e) {
    return toFormState(e);
  }
}

const strings = (form: FormData, skip: string[]) => Object.fromEntries([...form.entries()].filter(([k, v]) => !skip.includes(k) && typeof v === "string")) as Record<string, string>;

export async function reportPaymentAction(form: FormData) {
  return tenantRun("Thanks! We'll check your payment and update your balance.", async (t, ip) => {
    if (!(form instanceof FormData)) throw new Error("Bad request");
    return (await reportPayment(t, strings(form, ["proof"]) as never, form.get("proof"), ip)).id;
  });
}

export async function openRequestAction(form: FormData) {
  return tenantRun("Request sent. We'll be in touch.", async (t, ip) => {
    if (!(form instanceof FormData)) throw new Error("Bad request");
    return (await openRequest(t, strings(form, ["photos"]) as never, form.getAll("photos"), ip)).id;
  });
}

/** D-084: the tenant opened Notifications. */
export async function markNoticesSeenAction() {
  const t = await getTenantContext();
  if (!t) return;
  await tenantReadAll(t);
  revalidatePath("/portal", "layout");
}
