"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getStaffContext } from "@/lib/auth/session";
import { UnauthenticatedError } from "@/lib/permissions/context";
import { requestMeta } from "@/lib/request";
import { toFormState } from "@/server/action-result";
import type { FormState } from "@/server/validation";
import { disconnectGmailAccount, discardHeld, sendAllHeld, sendHeld, sendTestEmail } from "@/server/email-admin";

const id = z.string().min(1).max(50);

async function run(fn: (s: { ctx: NonNullable<Awaited<ReturnType<typeof getStaffContext>>>; ip?: string }) => Promise<string>): Promise<FormState> {
  try {
    const ctx = await getStaffContext();
    if (!ctx) throw new UnauthenticatedError();
    const { ip } = await requestMeta();
    const message = await fn({ ctx, ip: ip ?? undefined });
    revalidatePath("/admin/email");
    return { ok: true, message };
  } catch (e) {
    // A failed send may have found that Gmail stopped working: show that right away.
    revalidatePath("/admin/email");
    return toFormState(e);
  }
}

export async function sendTestEmailAction() {
  return run(async ({ ctx, ip }) => {
    const r = await sendTestEmail(ctx, ip);
    return r.sendsForReal ? `Test email sent to ${r.to}. Check that inbox (and the spam folder).` : "Test email written to the server log. Set up email to send it for real.";
  });
}

export async function disconnectGmailAction() {
  return run(async ({ ctx, ip }) => {
    await disconnectGmailAccount(ctx, ip);
    return "Gmail disconnected. No email goes out until you connect an account.";
  });
}

export async function sendHeldAction(emailId: string, input: { subject: string; text: string; edited: boolean }) {
  return run(async ({ ctx, ip }) => {
    await sendHeld(ctx, id.parse(emailId), input, ip);
    return "Email sent.";
  });
}

export async function sendAllHeldAction() {
  return run(async ({ ctx, ip }) => {
    const r = await sendAllHeld(ctx, ip);
    return r.failed ? `${r.sent} sent, ${r.failed} could not be sent (see the log).` : `${r.sent} ${r.sent === 1 ? "email" : "emails"} sent.`;
  });
}

export async function discardHeldAction(emailId: string) {
  return run(async ({ ctx, ip }) => {
    await discardHeld(ctx, id.parse(emailId), ip);
    return "Email discarded. It won't be sent.";
  });
}
