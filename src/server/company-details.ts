import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { authorize } from "@/lib/permissions/authorize";
import type { StaffContext } from "@/lib/permissions/context";
import { US_STATES } from "./portfolio";
import { optText, reqText } from "./st/common";

/** The company's name and contact details, edited in Admin → Company (D-091). */

const blankToNull = (v: unknown) => (typeof v === "string" && !v.trim() ? null : v);

/** US numbers are stored the same way however they were typed; others keep their own format. */
const phone = optText(30).transform((v, c) => {
  if (!v) return null;
  const digits = v.replace(/\D/g, "");
  if (!/^[+\d().\-\s]+$/.test(v) || digits.length < 7 || digits.length > 15) {
    c.addIssue({ code: "custom", message: "Enter a full phone number, like (215) 555-0142." });
    return z.NEVER;
  }
  const us = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  return us.length === 10 && (!v.startsWith("+") || digits.length === 11) ? `(${us.slice(0, 3)}) ${us.slice(3, 6)}-${us.slice(6)}` : v;
});

export const companyInput = z.object({
  name: reqText(100, "Enter your company's name."),
  legalName: optText(150),
  guestSiteName: optText(100),
  phone,
  email: z.preprocess(blankToNull, z.string().trim().toLowerCase().max(254).email("Enter a full email address.").nullish()).transform((v) => v ?? null),
  address1: optText(150),
  address2: optText(100),
  city: optText(100),
  state: z.preprocess(blankToNull, z.enum(US_STATES, { message: "Choose a state." }).nullish()).transform((v) => v ?? null),
  zip: z.preprocess(blankToNull, z.string().trim().regex(/^\d{5}(-\d{4})?$/, "Enter a 5-digit ZIP code.").nullish()).transform((v) => v ?? null),
});

const select = { name: true, legalName: true, guestSiteName: true, phone: true, email: true, address1: true, address2: true, city: true, state: true, zip: true } as const;

export async function getCompanyDetails(ctx: StaffContext) {
  authorize(ctx, "settings.manage");
  return db.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select });
}
export type CompanyDetails = Awaited<ReturnType<typeof getCompanyDetails>>;

export async function saveCompanyDetails(ctx: StaffContext, input: Partial<Record<keyof typeof select, string>>, ip?: string) {
  authorize(ctx, "settings.manage");
  const d = companyInput.parse(input);
  const before = await getCompanyDetails(ctx);
  const changed = (Object.keys(select) as (keyof typeof select)[]).filter((k) => before[k] !== d[k]);
  if (!changed.length) return;
  await db.company.update({ where: { id: ctx.companyId }, data: d });
  await audit({ action: "company.update", actorId: ctx.userId, companyId: ctx.companyId, targetType: "Company", targetId: ctx.companyId, meta: { changed }, ip });
}
