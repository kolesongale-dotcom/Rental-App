import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { authorize } from "@/lib/permissions/authorize";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import { db } from "@/lib/db";
import { hit } from "@/lib/auth/rate-limit";
import { hashToken } from "@/lib/auth/tokens";
import { formatISODate, fromDb, isISODate, toDb } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { PAYMENT_METHODS } from "@/lib/payments/allocate";
import { timeText } from "@/lib/stays/listing";
import { DEFAULT_STAY_TERMS, TURNOVER_CHECKLIST } from "@/lib/stays/ops";
import type { Prisma } from "@/generated/prisma/client";
import { companyToday } from "../company";
import { ValidationError } from "../errors";
import { dollarsToCents, optText } from "./common";
import { agreementFor, readStoredFile } from "../agreements";
import { notifyStaff } from "../notify-staff";

/**
 * What follows a stay's status (D-065, D-066, D-067):
 * confirmed → rental agreement to sign, deposit record (if any), turnover clean;
 * cancelled or declined → unsigned agreement void, expected deposit not needed, open clean cancelled.
 * Every step is idempotent, so the daily sweep can call it again safely.
 */

type Tx = Prisma.TransactionClient;

const longDay = (s: string) => new Date(`${s}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The full text of a stay's rental agreement, built from the booking's frozen snapshot. When the
 * property has an agreement file (D-072), the file is the terms and the text names it with its
 * SHA-256 fingerprint; otherwise the company's wording (or the starter wording) is used.
 */
async function agreementText(tx: Tx, reservationId: string, file: { name: string; sha256: string } | null) {
  const r = await tx.reservation.findUniqueOrThrow({
    where: { id: reservationId },
    include: {
      guest: { select: { firstName: true, lastName: true, email: true } },
      property: { select: { address1: true, address2: true, city: true, state: true, zip: true } },
      company: { select: { name: true, legalName: true, stayAgreementTerms: true } },
    },
  });
  const snap = r.bookingSnapshot as { listing?: { title: string; checkInTime: string; checkOutTime: string; houseRules?: string[] }; policy?: { name: string; summary: string; fullTerms: string | null } | null };
  const l = snap.listing;
  const p = r.property;
  const guests = [plural(r.adults, "adult"), r.children ? plural(r.children, "child", "children") : "", r.pets ? plural(r.pets, "pet") : ""].filter(Boolean).join(", ");
  const parts = [
    "RENTAL AGREEMENT",
    `${l?.title ?? "Stay"} · Confirmation ${r.confirmationCode}`,
    "",
    `Host: ${r.company.legalName || r.company.name}`,
    `Guest: ${r.guest.firstName} ${r.guest.lastName} (${r.guest.email})`,
    `Property: ${[p.address1, p.address2].filter(Boolean).join(", ")}, ${p.city}, ${p.state} ${p.zip}`,
    `Arrival: ${longDay(fromDb(r.checkIn))}${l ? `, from ${timeText(l.checkInTime)}` : ""}`,
    `Departure: ${longDay(fromDb(r.checkOut))}${l ? `, by ${timeText(l.checkOutTime)}` : ""}`,
    `Nights: ${r.nights}. Guests: ${guests}.`,
    `Total: ${formatCents(r.totalCents)} (nights, fees and taxes).${r.depositCents ? ` Refundable security deposit: ${formatCents(r.depositCents)}.` : ""}`,
    "",
    "TERMS",
    file
      ? `The terms are in the attached document "${file.name}" (SHA-256 ${file.sha256}), which forms part of this agreement. The guest confirms they have read it.`
      : (r.company.stayAgreementTerms || DEFAULT_STAY_TERMS).trim(),
  ];
  if (l?.houseRules?.length) parts.push("", "HOUSE RULES", ...l.houseRules.map((x) => `- ${x}`));
  if (snap.policy) parts.push("", `CANCELLATION POLICY: ${snap.policy.name}`, snap.policy.summary, ...(snap.policy.fullTerms ? [snap.policy.fullTerms] : []));
  return { text: parts.join("\n"), r };
}

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

async function issueAgreement(tx: Tx, reservationId: string, createdById: string | null) {
  const { propertyId } = await tx.reservation.findUniqueOrThrow({ where: { id: reservationId }, select: { propertyId: true } });
  const file = await agreementFor(tx, propertyId, "short_term");
  const { text, r } = await agreementText(tx, reservationId, file);
  const last = await tx.stayAgreement.findFirst({ where: { reservationId }, orderBy: { version: "desc" }, select: { version: true } });
  return tx.stayAgreement.create({
    data: {
      companyId: r.companyId, propertyId: r.propertyId, reservationId, version: (last?.version ?? 0) + 1, terms: text, termsHash: sha256(text), createdById,
      ...(file ? { templateId: file.id, fileId: file.fileId, fileSha256: file.sha256 } : {}),
    },
  });
}

/** Turnover clean for a stay: due on the check-out day, ready by the listing's check-in time. */
async function ensureTurnover(tx: Tx, reservationId: string, createdById: string | null) {
  const key = `turnover:${reservationId}`;
  if (await tx.propertyTask.findUnique({ where: { idempotencyKey: key }, select: { id: true } })) return;
  const r = await tx.reservation.findUniqueOrThrow({ where: { id: reservationId }, select: { companyId: true, propertyId: true, unitId: true, checkOut: true, confirmationCode: true, listing: { select: { title: true, checkInTime: true, checkOutTime: true } } } });
  await tx.propertyTask.create({
    data: {
      companyId: r.companyId,
      propertyId: r.propertyId,
      unitId: r.unitId,
      reservationId,
      type: "turnover_clean",
      title: `Turnover clean: ${r.listing.title}`,
      notes: `After stay ${r.confirmationCode}. The guest leaves by ${timeText(r.listing.checkOutTime)}; have it ready by ${timeText(r.listing.checkInTime)}.`,
      dueOn: r.checkOut,
      dueTime: r.listing.checkInTime,
      checklist: TURNOVER_CHECKLIST.map((label) => ({ label, done: false })),
      idempotencyKey: key,
      createdById,
    },
  });
}

/** Call inside the transaction that makes a stay confirmed (booking, approval) and from the sweep. */
export async function onStayConfirmed(tx: Tx, reservationId: string, actorId: string | null) {
  const r = await tx.reservation.findUniqueOrThrow({ where: { id: reservationId }, select: { companyId: true, propertyId: true, depositCents: true } });
  if (!(await tx.stayAgreement.findFirst({ where: { reservationId, status: { not: "void" } }, select: { id: true } }))) await issueAgreement(tx, reservationId, actorId);
  if (r.depositCents > 0 && !(await tx.securityDeposit.findUnique({ where: { reservationId }, select: { id: true } })))
    await tx.securityDeposit.create({ data: { companyId: r.companyId, propertyId: r.propertyId, reservationId, amountCents: r.depositCents } });
  await ensureTurnover(tx, reservationId, actorId);
}

/** Call inside the transaction that cancels, declines or marks a no-show, and from the sweep. */
export async function onStayClosed(tx: Tx, reservationId: string, how: "cancelled" | "declined" | "no_show", actorId: string | null) {
  const now = new Date();
  await tx.stayAgreement.updateMany({ where: { reservationId, status: "pending" }, data: { status: "void", voidedAt: now, voidedById: actorId, voidReason: how === "no_show" ? "Guest didn't arrive" : `Stay ${how}` } });
  await tx.securityDeposit.updateMany({ where: { reservationId, status: "expected" }, data: { status: "cancelled", updatedById: actorId } });
  // A no-show still leaves the unit to check, so its clean stays.
  if (how !== "no_show") await tx.propertyTask.updateMany({ where: { reservationId, type: "turnover_clean", status: "open" }, data: { status: "cancelled", cancelledAt: now } });
}

/** Daily: fill in anything a confirmed stay is missing, and tidy after closed ones. */
export async function sweepStayOps() {
  let fixed = 0;
  const live = await db.reservation.findMany({
    where: {
      status: { in: ["confirmed", "in_stay"] },
      OR: [{ agreements: { none: { status: { not: "void" } } } }, { tasks: { none: { type: "turnover_clean" } } }, { depositCents: { gt: 0 }, deposit: null }],
    },
    select: { id: true },
    take: 500,
  });
  for (const r of live) {
    await db.$transaction((tx) => onStayConfirmed(tx, r.id, null));
    fixed++;
  }
  const closed = await db.reservation.findMany({
    where: {
      status: { in: ["cancelled", "declined", "no_show"] },
      OR: [{ agreements: { some: { status: "pending" } } }, { deposit: { status: "expected" } }],
    },
    select: { id: true, status: true },
    take: 500,
  });
  for (const r of closed) {
    await db.$transaction((tx) => onStayClosed(tx, r.id, r.status as "cancelled" | "declined" | "no_show", null));
    fixed++;
  }
  return { stayOpsFixed: fixed };
}

// ───────────────────────── Agreements: guest ─────────────────────────

async function tripReservation(token: string) {
  if (!/^[\w-]{20,100}$/.test(token)) return null;
  return db.reservation.findUnique({ where: { tripTokenHash: hashToken(token) }, select: { id: true, companyId: true, propertyId: true, status: true, confirmationCode: true, guest: { select: { firstName: true, lastName: true } }, listing: { select: { title: true } } } });
}

export async function getTripAgreement(token: string) {
  const r = await tripReservation(token);
  if (!r) return null;
  const a = await db.stayAgreement.findFirst({
    where: { reservationId: r.id, status: { not: "void" } },
    select: { id: true, version: true, status: true, terms: true, signerName: true, signedAt: true, file: { select: { originalName: true, mimeType: true, sizeBytes: true } }, template: { select: { name: true } } },
  });
  return { reservation: r, agreement: a, canSign: !!a && a.status === "pending" && (r.status === "confirmed" || r.status === "in_stay") };
}

/** The agreement file for a trip link: only the current agreement's own frozen file. */
export async function tripAgreementFile(token: string) {
  const r = await tripReservation(token);
  if (!r) return null;
  const a = await db.stayAgreement.findFirst({ where: { reservationId: r.id, status: { not: "void" }, fileId: { not: null } }, select: { fileId: true } });
  return a?.fileId ? readStoredFile(a.fileId) : null;
}

export const signInput = z.object({
  signerName: z.string().trim().min(2, "Type your full name.").max(120, "Keep it under 120 characters."),
  agree: z.literal(true, { message: "Tick the box to agree." }),
  version: z.coerce.number().int().min(1),
});

/** The guest signs by typing their name. Evidence: time, IP, browser, and a fingerprint of the exact text. */
export async function signAgreement(token: string, input: z.input<typeof signInput>, meta: { ip: string | null; userAgent: string | null }) {
  const d = signInput.parse(input);
  const r = await tripReservation(token);
  if (!r) throw new ValidationError("This trip link isn't valid.");
  const limit = await hit(`stay-sign:${meta.ip ?? "unknown"}`, 20, 15 * 60);
  if (!limit.ok) throw new ValidationError("Too many tries. Please wait a few minutes and try again.");
  if (r.status !== "confirmed" && r.status !== "in_stay") throw new ValidationError("This stay can't be signed for now.");
  const now = new Date();
  await db.$transaction(async (tx) => {
    // Only the version the guest read can be signed (the host may have re-issued it meanwhile).
    const signed = await tx.stayAgreement.updateMany({
      where: { reservationId: r.id, version: d.version, status: "pending" },
      data: { status: "signed", signerName: d.signerName, signedAt: now, signerIp: meta.ip, signerUserAgent: meta.userAgent?.slice(0, 255) ?? null },
    });
    if (signed.count !== 1) throw new ValidationError("This agreement changed or is already signed. Reload the page.");
    await audit({ action: "agreement.sign", companyId: r.companyId, targetType: "Reservation", targetId: r.id, propertyId: r.propertyId, meta: { code: r.confirmationCode, version: d.version }, ip: meta.ip ?? undefined }, tx);
  });
  await notifyStaff({
    companyId: r.companyId,
    propertyId: r.propertyId,
    kind: "agreement_status",
    subject: `Agreement signed: ${r.guest.firstName} ${r.guest.lastName} (${r.listing.title})`,
    lines: [`${r.guest.firstName} ${r.guest.lastName} signed the rental agreement for stay ${r.confirmationCode} as "${d.signerName}".`],
    path: `/st/reservations/${r.id}`,
    action: "Open the reservation",
    dedupeKey: `agreement_signed:${r.id}:${d.version}`,
  });
}

// ───────────────────────── Agreements: staff ─────────────────────────

const AGREEMENT_VIEWS = ["unsigned", "signed", "void", "all"] as const;

export async function agreementTable(ctx: StaffContext, sp: Record<string, string | string[] | undefined>, propertyId?: string | null) {
  authorize(ctx, "reservations.view", { propertyId });
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const view = (AGREEMENT_VIEWS as readonly string[]).includes(one("view")) ? (one("view") as (typeof AGREEMENT_VIEWS)[number]) : "unsigned";
  const q = one("q").trim().slice(0, 100).toLowerCase();
  const rows = (
    await scopedDb(ctx).stayAgreement.findMany({
      where: propertyId ? { propertyId } : {},
      orderBy: { createdAt: "desc" },
      select: { id: true, version: true, status: true, signerName: true, signedAt: true, createdAt: true, reservation: { select: { id: true, confirmationCode: true, status: true, checkIn: true, checkOut: true, guest: { select: { firstName: true, lastName: true } }, listing: { select: { title: true } } } } },
    })
  ).map((a) => ({ ...a, guest: `${a.reservation.guest.firstName} ${a.reservation.guest.lastName}`, checkIn: fromDb(a.reservation.checkIn), checkOut: fromDb(a.reservation.checkOut) }));
  const inView = (a: (typeof rows)[number], v: (typeof AGREEMENT_VIEWS)[number]) => v === "all" || (v === "unsigned" ? a.status === "pending" : a.status === v);
  const matching = rows.filter((a) => inView(a, view) && (!q || `${a.guest} ${a.reservation.confirmationCode} ${a.reservation.listing.title}`.toLowerCase().includes(q)));
  return { view, q, rows: matching, total: rows.length, counts: Object.fromEntries(AGREEMENT_VIEWS.map((v) => [v, rows.filter((a) => inView(a, v)).length])) as Record<(typeof AGREEMENT_VIEWS)[number], number> };
}

export async function getAgreement(ctx: StaffContext, id: string) {
  authorize(ctx, "reservations.view");
  const a = await scopedDb(ctx).stayAgreement.findFirst({
    where: { id },
    include: {
      reservation: { select: { id: true, confirmationCode: true, status: true, checkIn: true, checkOut: true, guest: { select: { firstName: true, lastName: true, email: true } }, listing: { select: { title: true } } } },
      file: { select: { id: true, originalName: true, mimeType: true, sha256: true } },
      template: { select: { name: true } },
    },
  });
  if (!a) throw new NotFoundError();
  const ids = [a.createdById, a.voidedById].filter(Boolean) as string[];
  const users = ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  const versions = await scopedDb(ctx).stayAgreement.findMany({ where: { reservationId: a.reservationId }, orderBy: { version: "asc" }, select: { id: true, version: true, status: true } });
  return { ...a, createdBy: users.find((u) => u.id === a.createdById)?.name ?? null, voidedBy: users.find((u) => u.id === a.voidedById)?.name ?? null, versions, hashOk: sha256(a.terms) === a.termsHash && (!a.file || a.file.sha256 === a.fileSha256) };
}

/** Void an unsigned agreement and issue a new one with today's wording (e.g. after the terms were edited). */
export async function reissueAgreement(ctx: StaffContext, reservationId: string, ip?: string) {
  const r = await scopedDb(ctx).reservation.findFirst({ where: { id: reservationId }, select: { id: true, propertyId: true, status: true, confirmationCode: true } });
  if (!r) throw new NotFoundError();
  authorize(ctx, "reservations.manage", { propertyId: r.propertyId });
  if (r.status !== "confirmed" && r.status !== "in_stay") throw new ValidationError("Only a confirmed or current stay gets a new agreement.");
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Reservation" WHERE id = ${r.id} FOR UPDATE`;
    const current = await tx.stayAgreement.findFirst({ where: { reservationId: r.id, status: { not: "void" } } });
    if (current?.status === "signed") throw new ValidationError("The guest already signed this agreement. A signed agreement stays as it is.");
    if (current) await tx.stayAgreement.update({ where: { id: current.id }, data: { status: "void", voidedAt: new Date(), voidedById: ctx.userId, voidReason: "Re-issued" } });
    const a = await issueAgreement(tx, r.id, ctx.userId);
    await audit({ action: "agreement.reissue", actorId: ctx.userId, companyId: ctx.companyId, targetType: "Reservation", targetId: r.id, propertyId: r.propertyId, meta: { code: r.confirmationCode, version: a.version }, ip }, tx);
    return a.id;
  });
}

export const termsInput = z.object({ stayAgreementTerms: optText(20000) });

export async function getAgreementTerms(ctx: StaffContext) {
  authorize(ctx, "reservations.view");
  const c = await db.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select: { stayAgreementTerms: true } });
  return { custom: c.stayAgreementTerms, text: c.stayAgreementTerms || DEFAULT_STAY_TERMS, isDefault: !c.stayAgreementTerms };
}

/** Owner-level wording; applies to agreements issued from now on. Needs listings.manage on every property. */
export async function updateAgreementTerms(ctx: StaffContext, input: z.input<typeof termsInput>, ip?: string) {
  const d = termsInput.parse(input);
  authorize(ctx, "listings.manage");
  if (!ctx.propertyScope.all) throw new ValidationError("Only someone with access to every property can change the agreement wording.");
  await db.company.update({ where: { id: ctx.companyId }, data: { stayAgreementTerms: d.stayAgreementTerms } });
  await audit({ action: "agreement.terms", actorId: ctx.userId, companyId: ctx.companyId, targetType: "Company", targetId: ctx.companyId, ip });
}

// ───────────────────────── Deposits ─────────────────────────

export const depositReceiveInput = z.object({
  receivedOn: z.string().refine(isISODate, "Pick the date it was received."),
  method: z.enum(PAYMENT_METHODS, { message: "Choose how it was paid." }),
  reference: optText(100),
});

export const depositSettleInput = z.object({
  outcome: z.enum(["released", "partially_kept", "kept"], { message: "Choose what happened." }),
  settledOn: z.string().refine(isISODate, "Pick the date."),
  kept: dollarsToCents({ label: "the amount kept" }),
  keptReason: optText(500),
});

async function depositFor(ctx: StaffContext, reservationId: string) {
  const dep = await scopedDb(ctx).securityDeposit.findFirst({ where: { reservationId }, include: { reservation: { select: { confirmationCode: true } } } });
  if (!dep) throw new NotFoundError();
  authorize(ctx, "st.payments.manage", { propertyId: dep.propertyId });
  return dep;
}

export async function receiveDeposit(ctx: StaffContext, reservationId: string, input: z.input<typeof depositReceiveInput>, ip?: string) {
  const d = depositReceiveInput.parse(input);
  const dep = await depositFor(ctx, reservationId);
  if (d.receivedOn > (await companyToday(ctx.companyId))) throw new ValidationError("The date can't be in the future.", "receivedOn");
  const moved = await db.securityDeposit.updateMany({ where: { id: dep.id, status: "expected" }, data: { status: "received", receivedOn: toDb(d.receivedOn), method: d.method, reference: d.reference, updatedById: ctx.userId } });
  if (moved.count !== 1) throw new ValidationError("This deposit was already updated. Reload the page.");
  await audit({ action: "deposit.receive", actorId: ctx.userId, companyId: ctx.companyId, targetType: "Reservation", targetId: reservationId, propertyId: dep.propertyId, meta: { code: dep.reservation.confirmationCode, amountCents: dep.amountCents }, ip });
}

export async function settleDeposit(ctx: StaffContext, reservationId: string, input: z.input<typeof depositSettleInput>, ip?: string) {
  const d = depositSettleInput.parse(input);
  const dep = await depositFor(ctx, reservationId);
  if (d.settledOn > (await companyToday(ctx.companyId))) throw new ValidationError("The date can't be in the future.", "settledOn");
  if (dep.receivedOn && d.settledOn < fromDb(dep.receivedOn)) throw new ValidationError(`The date can't be before it was received (${formatISODate(fromDb(dep.receivedOn))}).`, "settledOn");
  const kept = d.outcome === "released" ? 0 : d.outcome === "kept" ? dep.amountCents : (d.kept ?? 0);
  if (d.outcome === "partially_kept" && (kept <= 0 || kept >= dep.amountCents)) throw new ValidationError(`Enter an amount between $0.01 and ${formatCents(dep.amountCents - 1)}.`, "kept");
  if (d.outcome !== "released" && !d.keptReason) throw new ValidationError("Say why it's kept (the guest should be told).", "keptReason");
  const moved = await db.securityDeposit.updateMany({ where: { id: dep.id, status: "received" }, data: { status: d.outcome, settledOn: toDb(d.settledOn), keptCents: kept, keptReason: d.outcome === "released" ? null : d.keptReason, updatedById: ctx.userId } });
  if (moved.count !== 1) throw new ValidationError("Record the deposit as received first, or reload the page.");
  await audit({ action: `deposit.${d.outcome}`, actorId: ctx.userId, companyId: ctx.companyId, targetType: "Reservation", targetId: reservationId, propertyId: dep.propertyId, meta: { code: dep.reservation.confirmationCode, keptCents: kept }, ip });
}

