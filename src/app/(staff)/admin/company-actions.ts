"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getStaffContext } from "@/lib/auth/session";
import { UnauthenticatedError } from "@/lib/permissions/context";
import { requestMeta } from "@/lib/request";
import { toFormState } from "@/server/action-result";
import { saveCompanyDetails } from "@/server/company-details";
import type { FormState } from "@/server/validation";

export async function saveCompanyAction(input: unknown): Promise<FormState> {
  try {
    const ctx = await getStaffContext();
    if (!ctx) throw new UnauthenticatedError();
    const { ip } = await requestMeta();
    await saveCompanyDetails(ctx, z.record(z.string(), z.unknown()).parse(input) as Parameters<typeof saveCompanyDetails>[1], ip ?? undefined);
    // The name and contact details show all over the app.
    revalidatePath("/", "layout");
    return { ok: true, message: "Company details saved." };
  } catch (e) {
    return toFormState(e);
  }
}
