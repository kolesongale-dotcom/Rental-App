import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { authorize } from "@/lib/permissions/authorize";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import { optText, reqText, yesNo } from "./common";

/**
 * The company's cancellation policies (Openfront Rental "Pricing", MIT). Rate plans and seasons
 * were retired for date-range prices on each unit (D-085, src/server/st/prices.ts).
 */

// ───────────────────────── Cancellation policies ─────────────────────────

export const policyInput = z
  .object({
    name: reqText(80, "Enter a name."),
    type: z.enum(["flexible", "moderate", "strict", "custom"]),
    summary: reqText(300, "Write a one-line summary guests will see."),
    fullTerms: optText(5000),
    freeCancelDays: z.coerce.number({ message: "Enter a number of days." }).min(0, "Use 0 or more days.").max(365, "Use at most 365 days."),
    isActive: yesNo,
  })
  .strict();

export async function listPolicies(ctx: StaffContext) {
  authorize(ctx, "rates.view");
  const rows = await scopedDb(ctx).cancellationPolicy.findMany({
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    include: { _count: { select: { listings: { where: { deletedAt: null } }, ratePlans: true } } },
  });
  return rows.map((p) => ({ ...p, freeCancelDays: Math.round((p.freeCancelHours / 24) * 10) / 10, uses: p._count.listings + p._count.ratePlans }));
}

export async function savePolicy(ctx: StaffContext, id: string | null, input: z.input<typeof policyInput>, ip?: string) {
  authorize(ctx, "rates.manage");
  const d = policyInput.parse(input);
  const data = { name: d.name, type: d.type, summary: d.summary, fullTerms: d.fullTerms, freeCancelHours: Math.round(d.freeCancelDays * 24), isActive: d.isActive };
  let policyId = id;
  if (id) {
    const p = await scopedDb(ctx).cancellationPolicy.findFirst({ where: { id }, select: { id: true } });
    if (!p) throw new NotFoundError();
    await scopedDb(ctx).cancellationPolicy.update({ where: { id }, data });
  } else {
    policyId = (await scopedDb(ctx).cancellationPolicy.create({ data: { ...data, companyId: ctx.companyId }, select: { id: true } })).id;
  }
  await audit({ action: id ? "rates.policy_update" : "rates.policy_create", actorId: ctx.userId, companyId: ctx.companyId, targetType: "cancellation_policy", targetId: policyId!, meta: data, ip });
  return policyId!;
}
