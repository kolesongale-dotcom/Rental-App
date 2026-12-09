import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { authorize } from "@/lib/permissions/authorize";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import { optText, reqText } from "./st/common";
import { ValidationError } from "./errors";

/**
 * D-086: one Payment page for tenants and guests (owner, D-085 step 6). The app still takes no
 * payments (D-020): the page lists the company's ways to pay (links and/or instructions), with
 * what is being paid and the reference to quote. A lease's own payment link, if one is set,
 * still wins for that lease; listings no longer have one.
 */

const httpsLink = z
  .string()
  .trim()
  .max(500)
  .optional()
  .transform((v, c) => {
    if (!v) return null;
    try {
      const u = new URL(v);
      if (u.protocol === "https:") return u.toString();
    } catch {}
    c.addIssue({ code: "custom", message: "Paste the full link, starting with https://" });
    return z.NEVER;
  });

export const optionInput = z
  .object({
    label: reqText(60, "Give it a name, like “Zelle” or “Pay by card”."),
    url: httpsLink,
    instructions: optText(1000),
    isActive: z.boolean().default(true),
  })
  .refine((d) => d.url || d.instructions, { message: "Add a link, instructions, or both.", path: ["instructions"] });

export async function getPaymentPage(ctx: StaffContext) {
  authorize(ctx, "settings.manage");
  const [company, options] = await Promise.all([
    db.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select: { paymentPageNote: true } }),
    scopedDb(ctx).paymentOption.findMany({ orderBy: [{ position: "asc" }, { createdAt: "asc" }] }),
  ]);
  return { note: company.paymentPageNote, options: options.map((o) => ({ id: o.id, label: o.label, url: o.url, instructions: o.instructions, isActive: o.isActive })) };
}

export async function savePaymentOption(ctx: StaffContext, id: string | null, input: z.input<typeof optionInput>, ip?: string) {
  authorize(ctx, "settings.manage");
  const d = optionInput.parse(input);
  const sdb = scopedDb(ctx);
  if (id) {
    if (!(await sdb.paymentOption.findFirst({ where: { id } }))) throw new NotFoundError();
    await sdb.paymentOption.update({ where: { id }, data: d });
  } else {
    if ((await sdb.paymentOption.count()) >= 20) throw new ValidationError("That's plenty of ways to pay (20 at most).");
    const last = await sdb.paymentOption.findFirst({ orderBy: { position: "desc" }, select: { position: true } });
    id = (await sdb.paymentOption.create({ data: { ...d, companyId: ctx.companyId, position: (last?.position ?? -1) + 1 } })).id;
  }
  await audit({ action: "payment_option.save", actorId: ctx.userId, companyId: ctx.companyId, targetType: "PaymentOption", targetId: id, meta: { label: d.label }, ip });
  return id;
}

export async function changePaymentOption(ctx: StaffContext, id: string, op: "up" | "down" | "delete", ip?: string) {
  authorize(ctx, "settings.manage");
  const sdb = scopedDb(ctx);
  const all = await sdb.paymentOption.findMany({ orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { id: true } });
  const i = all.findIndex((o) => o.id === id);
  if (i < 0) throw new NotFoundError();
  if (op === "delete") {
    await sdb.paymentOption.delete({ where: { id } });
  } else {
    const j = op === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= all.length) return;
    [all[i], all[j]] = [all[j], all[i]];
    await db.$transaction(all.map((o, n) => db.paymentOption.update({ where: { id: o.id }, data: { position: n } })));
  }
  await audit({ action: `payment_option.${op}`, actorId: ctx.userId, companyId: ctx.companyId, targetType: "PaymentOption", targetId: id, ip });
}

export async function savePaymentNote(ctx: StaffContext, input: { note?: string }, ip?: string) {
  authorize(ctx, "settings.manage");
  const note = optText(1000).parse(input?.note);
  await db.company.update({ where: { id: ctx.companyId }, data: { paymentPageNote: note } });
  await audit({ action: "payment_page.note", actorId: ctx.userId, companyId: ctx.companyId, targetType: "Company", targetId: ctx.companyId, ip });
}

// ───────────────────────── Public page ─────────────────────────

const REF = /^[A-Z0-9][A-Z0-9-]{1,29}$/;

/** The link tenants and guests follow: /pay, optionally with what is being paid. */
export function paymentPagePath(p: { ref?: string | null; amountCents?: number | null } = {}) {
  const q = new URLSearchParams();
  if (p.ref && REF.test(p.ref)) q.set("ref", p.ref);
  if (p.amountCents && p.amountCents > 0) q.set("amount", (p.amountCents / 100).toFixed(2));
  const s = q.toString();
  return `/pay${s ? `?${s}` : ""}`;
}
export const paymentPageUrl = (p: Parameters<typeof paymentPagePath>[0] = {}) => `${env().APP_URL}${paymentPagePath(p)}`;

/** Whether the company has a Payment page to send people to. */
export async function hasPaymentPage(companyId: string) {
  return (await db.paymentOption.count({ where: { companyId, isActive: true } })) > 0;
}

/** Where to send someone to pay: the lease's own link if it has one, else the Payment page, else nowhere. */
export async function payUrlFor(companyId: string, own: string | null | undefined, p: Parameters<typeof paymentPagePath>[0]) {
  if (own) return own;
  return (await hasPaymentPage(companyId)) ? paymentPageUrl(p) : null;
}

/** The public page. `ref` and `amount` only label the page; nothing is looked up from them. */
export async function publicPaymentPage(search: { ref?: string; amount?: string }) {
  const company = await db.company.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true, name: true, guestSiteName: true, phone: true, email: true, paymentPageNote: true } });
  if (!company) return null;
  const options = await db.paymentOption.findMany({ where: { companyId: company.id, isActive: true }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { id: true, label: true, url: true, instructions: true } });
  const ref = search.ref && REF.test(search.ref.toUpperCase()) ? search.ref.toUpperCase() : null;
  const amount = search.amount && /^\d{1,7}(\.\d{2})?$/.test(search.amount) ? Math.round(Number(search.amount) * 100) : null;
  return { name: company.guestSiteName || company.name, phone: company.phone, email: company.email, note: company.paymentPageNote, options, ref, amountCents: amount };
}
