"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getStaffContext } from "@/lib/auth/session";
import { UnauthenticatedError } from "@/lib/permissions/context";
import { requestMeta } from "@/lib/request";
import { toFormState } from "@/server/action-result";
import type { FormState } from "@/server/validation";
import { changePaymentOption, savePaymentNote, savePaymentOption } from "@/server/payment-page";

const id = z.string().min(1).max(50);
const plain = z.record(z.string(), z.unknown());

async function run(message: string, fn: (s: { ctx: NonNullable<Awaited<ReturnType<typeof getStaffContext>>>; ip?: string }) => Promise<unknown>): Promise<FormState> {
  try {
    const ctx = await getStaffContext();
    if (!ctx) throw new UnauthenticatedError();
    const { ip } = await requestMeta();
    await fn({ ctx, ip: ip ?? undefined });
    revalidatePath("/admin/payment-page");
    revalidatePath("/pay");
    return { ok: true, message };
  } catch (e) {
    return toFormState(e);
  }
}

export async function savePaymentOptionAction(optionId: string | null, input: unknown) {
  return run(optionId ? "Saved." : "Way to pay added.", ({ ctx, ip }) => savePaymentOption(ctx, optionId ? id.parse(optionId) : null, plain.parse(input) as never, ip));
}

export async function changePaymentOptionAction(optionId: string, op: unknown) {
  const o = z.enum(["up", "down", "delete"]).parse(op);
  return run(o === "delete" ? "Removed." : "Moved.", ({ ctx, ip }) => changePaymentOption(ctx, id.parse(optionId), o, ip));
}

export async function savePaymentNoteAction(input: unknown) {
  return run("Note saved.", ({ ctx, ip }) => savePaymentNote(ctx, plain.parse(input) as never, ip));
}
