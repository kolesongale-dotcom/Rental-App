"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getStaffContext } from "@/lib/auth/session";
import { UnauthenticatedError } from "@/lib/permissions/context";
import { requestMeta } from "@/lib/request";
import { toFormState } from "@/server/action-result";
import type { FormState } from "@/server/validation";
import { assignPropertyAgreement, makeDefaultAgreement, retireAgreement, updateAgreementTemplate, uploadAgreementTemplate } from "@/server/agreements";

const id = z.string().min(1).max(50);

async function run(message: string, fn: (s: { ctx: NonNullable<Awaited<ReturnType<typeof getStaffContext>>>; ip?: string }) => Promise<unknown>): Promise<FormState> {
  try {
    const ctx = await getStaffContext();
    if (!ctx) throw new UnauthenticatedError();
    const { ip } = await requestMeta();
    await fn({ ctx, ip: ip ?? undefined });
    revalidatePath("/admin/agreements");
    return { ok: true, message };
  } catch (e) {
    return toFormState(e);
  }
}

export async function uploadAgreementAction(form: FormData) {
  return run("Agreement uploaded.", async ({ ctx, ip }) => {
    if (!(form instanceof FormData)) throw new Error("Bad request");
    await uploadAgreementTemplate(ctx, form, ip);
  });
}

export async function updateAgreementAction(templateId: string, input: { name: string; notes?: string }) {
  return run("Agreement updated.", ({ ctx, ip }) => updateAgreementTemplate(ctx, id.parse(templateId), input, ip));
}

export async function defaultAgreementAction(templateId: string) {
  return run("Default changed.", ({ ctx, ip }) => makeDefaultAgreement(ctx, id.parse(templateId), ip));
}

export async function retireAgreementAction(templateId: string) {
  return run("Agreement retired.", ({ ctx, ip }) => retireAgreement(ctx, id.parse(templateId), ip));
}

export async function assignAgreementAction(propertyId: string, input: { kind: "long_term" | "short_term"; templateId: string | null }) {
  return run("Property updated.", ({ ctx, ip }) => assignPropertyAgreement(ctx, id.parse(propertyId), input, ip));
}
