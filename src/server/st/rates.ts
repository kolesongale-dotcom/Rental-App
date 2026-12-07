import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { authorize } from "@/lib/permissions/authorize";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import { db } from "@/lib/db";
import { fromDb, isISODate, toDb } from "@/lib/dates";
import { effectivePricing } from "@/lib/stays/listing";
import { companyToday } from "../company";
import { ValidationError } from "../errors";
import { dollarsToCents, listParams, optText, optWholeNumber, pageSlice, percent, reqText, yesNo } from "./common";

/**
 * Rates (Openfront Rental "Pricing", MIT): rate plans per listing with seasonal windows,
 * plus the company's cancellation policies. A listing without an active plan sells on its
 * own base rate; the default active plan replaces it.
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

// ───────────────────────── Rate plans ─────────────────────────

export const planInput = z
  .object({
    listingId: z.string().min(1, "Choose a listing.").max(50),
    name: reqText(80, "Enter a name."),
    baseNightly: dollarsToCents({ required: true, label: "the nightly rate" }),
    minStay: optWholeNumber(1, 365, "the minimum stay"),
    maxStay: optWholeNumber(1, 365, "the maximum stay"),
    weeklyDiscount: percent(0, 9000),
    monthlyDiscount: percent(0, 9000),
    cancellationPolicyId: optText(50),
    isDefault: yesNo,
  })
  .strict()
  .superRefine((v, c) => {
    if (v.maxStay != null && v.maxStay < (v.minStay ?? 1)) c.addIssue({ code: "custom", path: ["maxStay"], message: "The maximum stay can't be shorter than the minimum." });
  });

async function scopedListing(ctx: StaffContext, listingId: string) {
  const l = await scopedDb(ctx).listing.findFirst({ where: { id: listingId, deletedAt: null }, select: { id: true, propertyId: true, status: true } });
  if (!l) throw new ValidationError("Choose a listing.", "listingId");
  authorize(ctx, "rates.manage", { propertyId: l.propertyId });
  if (l.status === "archived") throw new ValidationError("That listing is archived.", "listingId");
  return l;
}

async function checkPolicy(ctx: StaffContext, id: string | null) {
  if (id && !(await scopedDb(ctx).cancellationPolicy.findFirst({ where: { id, isActive: true }, select: { id: true } }))) {
    throw new ValidationError("Choose a cancellation policy from the list.", "cancellationPolicyId");
  }
}

/** Only one default per listing (DB index): clear the old one in the same transaction. */
async function writePlan(ctx: StaffContext, listingId: string, planId: string | null, data: Omit<z.output<typeof planInput>, "listingId" | "baseNightly" | "weeklyDiscount" | "monthlyDiscount"> & { baseNightlyCents: number; weeklyDiscountBps: number; monthlyDiscountBps: number }) {
  return db.$transaction(async (tx) => {
    const count = await tx.ratePlan.count({ where: { listingId } });
    const isDefault = data.isDefault || (!planId && count === 0); // the first plan is the default
    if (isDefault) await tx.ratePlan.updateMany({ where: { listingId, isDefault: true, ...(planId ? { id: { not: planId } } : {}) }, data: { isDefault: false } });
    const row = { ...data, isDefault };
    return planId ? tx.ratePlan.update({ where: { id: planId }, data: row, select: { id: true } }) : tx.ratePlan.create({ data: { ...row, listingId }, select: { id: true } });
  });
}

export async function createRatePlan(ctx: StaffContext, input: z.input<typeof planInput>, ip?: string) {
  const d = planInput.parse(input);
  const l = await scopedListing(ctx, d.listingId);
  await checkPolicy(ctx, d.cancellationPolicyId);
  const { listingId, baseNightly, weeklyDiscount, monthlyDiscount, ...rest } = d;
  const p = await writePlan(ctx, listingId, null, { ...rest, baseNightlyCents: baseNightly, weeklyDiscountBps: weeklyDiscount ?? 0, monthlyDiscountBps: monthlyDiscount ?? 0 });
  await audit({ action: "rates.plan_create", actorId: ctx.userId, companyId: ctx.companyId, targetType: "rate_plan", targetId: p.id, propertyId: l.propertyId, meta: { name: d.name, baseNightlyCents: baseNightly }, ip });
  return p;
}

async function findPlan(ctx: StaffContext, id: string) {
  const p = await scopedDb(ctx).ratePlan.findFirst({ where: { id }, select: { id: true, listingId: true, status: true, isDefault: true, listing: { select: { propertyId: true, status: true } } } });
  if (!p) throw new NotFoundError();
  return p;
}

export async function updateRatePlan(ctx: StaffContext, id: string, input: z.input<typeof planInput>, ip?: string) {
  const d = planInput.parse(input);
  const p = await findPlan(ctx, id);
  authorize(ctx, "rates.manage", { propertyId: p.listing.propertyId });
  if (d.listingId !== p.listingId) throw new ValidationError("A rate plan stays on its listing.", "listingId");
  await checkPolicy(ctx, d.cancellationPolicyId);
  const { listingId, baseNightly, weeklyDiscount, monthlyDiscount, ...rest } = d;
  await writePlan(ctx, listingId, id, { ...rest, baseNightlyCents: baseNightly, weeklyDiscountBps: weeklyDiscount ?? 0, monthlyDiscountBps: monthlyDiscount ?? 0 });
  await audit({ action: "rates.plan_update", actorId: ctx.userId, companyId: ctx.companyId, targetType: "rate_plan", targetId: id, propertyId: p.listing.propertyId, meta: { name: d.name, baseNightlyCents: baseNightly }, ip });
}

const planStatusInput = z.object({ op: z.enum(["activate", "deactivate", "make_default"]) }).strict();

export async function setRatePlanStatus(ctx: StaffContext, id: string, input: z.input<typeof planStatusInput>, ip?: string) {
  const { op } = planStatusInput.parse(input);
  const p = await findPlan(ctx, id);
  authorize(ctx, "rates.manage", { propertyId: p.listing.propertyId });
  await db.$transaction(async (tx) => {
    if (op === "make_default") {
      await tx.ratePlan.updateMany({ where: { listingId: p.listingId, isDefault: true }, data: { isDefault: false } });
      await tx.ratePlan.update({ where: { id }, data: { isDefault: true, status: "active" } });
    } else {
      await tx.ratePlan.update({ where: { id }, data: { status: op === "activate" ? "active" : "inactive" } });
    }
  });
  await audit({ action: `rates.plan_${op}`, actorId: ctx.userId, companyId: ctx.companyId, targetType: "rate_plan", targetId: id, propertyId: p.listing.propertyId, ip });
}

// ───────────────────────── Seasons ─────────────────────────

export const seasonInput = z
  .object({
    name: reqText(80, "Enter a name."),
    startDate: z.string().refine(isISODate, "Pick the first night."),
    endDate: z.string().refine(isISODate, "Pick the date it ends."),
    kind: z.enum(["price", "adjust"]),
    nightly: dollarsToCents(),
    adjustment: percent(-9000, 50000, null),
    minStay: optWholeNumber(1, 365, "the minimum stay"),
    priority: z.coerce.number().int().min(0, "Use 0 to 100.").max(100, "Use 0 to 100.").default(0),
    isActive: yesNo,
  })
  .strict()
  .superRefine((v, c) => {
    if (v.endDate <= v.startDate) c.addIssue({ code: "custom", path: ["endDate"], message: "The end must be after the first night." });
    if (v.kind === "price" && !v.nightly) c.addIssue({ code: "custom", path: ["nightly"], message: "Enter a nightly price above $0." });
    if (v.kind === "adjust" && !v.adjustment) c.addIssue({ code: "custom", path: ["adjustment"], message: "Enter a percentage, like 20 or -15." });
  });

export async function saveSeason(ctx: StaffContext, planId: string, seasonId: string | null, input: z.input<typeof seasonInput>, ip?: string) {
  const d = seasonInput.parse(input);
  const p = await findPlan(ctx, planId);
  authorize(ctx, "rates.manage", { propertyId: p.listing.propertyId });
  const data = {
    name: d.name,
    startDate: toDb(d.startDate),
    endDate: toDb(d.endDate),
    nightlyCents: d.kind === "price" ? d.nightly : null,
    adjustmentBps: d.kind === "adjust" ? d.adjustment : null,
    minStay: d.minStay,
    priority: d.priority,
    isActive: d.isActive,
  };
  if (seasonId) {
    const s = await scopedDb(ctx).seasonalRate.findFirst({ where: { id: seasonId, ratePlanId: planId }, select: { id: true } });
    if (!s) throw new NotFoundError();
    await scopedDb(ctx).seasonalRate.update({ where: { id: seasonId }, data });
  } else {
    await scopedDb(ctx).ratePlan.update({ where: { id: planId }, data: { seasons: { create: data } } });
  }
  await audit({ action: seasonId ? "rates.season_update" : "rates.season_create", actorId: ctx.userId, companyId: ctx.companyId, targetType: "rate_plan", targetId: planId, propertyId: p.listing.propertyId, meta: { ...data, startDate: d.startDate, endDate: d.endDate }, ip });
}

export async function deleteSeason(ctx: StaffContext, planId: string, seasonId: string, ip?: string) {
  const p = await findPlan(ctx, planId);
  authorize(ctx, "rates.manage", { propertyId: p.listing.propertyId });
  const r = await scopedDb(ctx).seasonalRate.deleteMany({ where: { id: seasonId, ratePlanId: planId } });
  if (!r.count) throw new NotFoundError();
  await audit({ action: "rates.season_delete", actorId: ctx.userId, companyId: ctx.companyId, targetType: "rate_plan", targetId: planId, propertyId: p.listing.propertyId, meta: { seasonId }, ip });
}

// ───────────────────────── Reading ─────────────────────────

export const PLAN_VIEWS = ["all", "attention", "active", "inactive"] as const;

export async function ratePlanTable(ctx: StaffContext, sp: Record<string, string | string[] | undefined>, propertyId?: string | null) {
  authorize(ctx, "rates.view", { propertyId });
  const p = listParams(sp, PLAN_VIEWS, "all");
  const today = await companyToday(ctx.companyId);
  const plans = await scopedDb(ctx).ratePlan.findMany({
    where: { listing: { deletedAt: null, ...(propertyId ? { propertyId } : {}) } },
    include: {
      listing: { select: { id: true, title: true, status: true, cancellationPolicyId: true, minStay: true, maxStay: true, property: { select: { name: true } } } },
      cancellationPolicy: { select: { id: true, name: true } },
      seasons: { where: { isActive: true, endDate: { gt: toDb(today) } }, orderBy: { startDate: "asc" } },
    },
    orderBy: [{ listing: { title: "asc" } }, { isDefault: "desc" }, { name: "asc" }],
  });
  const rows = plans.map((plan) => {
    const policy = plan.cancellationPolicy ?? null;
    const gaps = [plan.status === "inactive" && "Inactive", plan.baseNightlyCents <= 0 && "No nightly rate", !policy && !plan.listing.cancellationPolicyId && "No cancellation policy"].filter(Boolean) as string[];
    return {
      id: plan.id,
      name: plan.name,
      status: plan.status,
      isDefault: plan.isDefault,
      baseNightlyCents: plan.baseNightlyCents,
      minStay: plan.minStay ?? plan.listing.minStay,
      maxStay: plan.maxStay ?? plan.listing.maxStay,
      weeklyDiscountBps: plan.weeklyDiscountBps,
      monthlyDiscountBps: plan.monthlyDiscountBps,
      listing: plan.listing,
      policyName: policy?.name ?? null,
      policyFromListing: !policy && !!plan.listing.cancellationPolicyId,
      seasons: plan.seasons.length,
      nextSeason: plan.seasons[0] ? { name: plan.seasons[0].name, startDate: fromDb(plan.seasons[0].startDate), endDate: fromDb(plan.seasons[0].endDate) } : null,
      gaps,
    };
  });
  const inView = (r: (typeof rows)[number], v: (typeof PLAN_VIEWS)[number]) => (v === "all" ? true : v === "attention" ? r.gaps.length > 0 : r.status === v);
  const q = p.q.toLowerCase();
  const matching = rows.filter((r) => inView(r, p.view) && (!q || `${r.name} ${r.listing.title} ${r.policyName ?? ""}`.toLowerCase().includes(q)));

  // Listings that are live but can't be priced (no active plan and no base rate).
  const listings = await scopedDb(ctx).listing.findMany({
    where: { deletedAt: null, status: "published", ...(propertyId ? { propertyId } : {}) },
    select: { id: true, title: true, baseNightlyCents: true, minStay: true, maxStay: true, cancellationPolicyId: true, ratePlans: { select: { id: true, name: true, status: true, isDefault: true, baseNightlyCents: true, minStay: true, maxStay: true, weeklyDiscountBps: true, monthlyDiscountBps: true, cancellationPolicyId: true } } },
  });
  const unpriced = listings.filter((l) => effectivePricing(l, l.ratePlans).baseNightlyCents <= 0).map((l) => ({ id: l.id, title: l.title }));
  return {
    ...p,
    page: pageSlice(matching, p.page),
    matching: matching.length,
    total: rows.length,
    counts: Object.fromEntries(PLAN_VIEWS.map((v) => [v, rows.filter((r) => inView(r, v)).length])) as Record<(typeof PLAN_VIEWS)[number], number>,
    stats: { active: rows.filter((r) => r.status === "active").length, liveListings: listings.length, unpriced, seasons: rows.reduce((a, r) => a + r.seasons, 0) },
  };
}

export async function getRatePlan(ctx: StaffContext, id: string) {
  authorize(ctx, "rates.view");
  const plan = await scopedDb(ctx).ratePlan.findFirst({
    where: { id },
    include: {
      listing: { select: { id: true, title: true, status: true, minStay: true, maxStay: true, cancellationPolicyId: true, property: { select: { id: true, name: true } }, cancellationPolicy: { select: { name: true } } } },
      cancellationPolicy: { select: { id: true, name: true, summary: true } },
      seasons: { orderBy: [{ startDate: "asc" }] },
    },
  });
  if (!plan) throw new NotFoundError();
  const today = await companyToday(ctx.companyId);
  return {
    ...plan,
    seasons: plan.seasons.map((s) => ({ ...s, startDate: fromDb(s.startDate), endDate: fromDb(s.endDate), past: fromDb(s.endDate) <= today })),
    today,
  };
}

export type RatePlanDetail = Awaited<ReturnType<typeof getRatePlan>>;

export async function ratePlanFormDeps(ctx: StaffContext) {
  authorize(ctx, "rates.view");
  const [listings, policies] = await Promise.all([
    scopedDb(ctx).listing.findMany({ where: { deletedAt: null, status: { not: "archived" } }, select: { id: true, title: true, property: { select: { name: true } } }, orderBy: { title: "asc" } }),
    scopedDb(ctx).cancellationPolicy.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return { listings: listings.map((l) => ({ id: l.id, label: `${l.title} · ${l.property.name}` })), policies };
}
