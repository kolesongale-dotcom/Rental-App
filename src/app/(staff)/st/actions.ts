"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getStaffContext } from "@/lib/auth/session";
import { UnauthenticatedError } from "@/lib/permissions/context";
import { requestMeta } from "@/lib/request";
import type { Quote } from "@/lib/stays/pricing";
import { toFormState } from "@/server/action-result";
import type { FormState } from "@/server/validation";
import { addPhotos, changePhoto, saveBookingPage, setBookingVisible, checkPrice, deleteFee, deleteTax, saveFee, saveTax, setListingStatus } from "@/server/st/listings";
import { savePolicy } from "@/server/st/rates";
import { deletePriceRanges, fillPriceRanges, savePriceRange, savePriceSettings } from "@/server/st/prices";
import { createBlock, releaseBlock } from "@/server/st/calendar";
import { changeReservation, createReservation, keepReservationHold, operatorQuote, recordStayPayment, updateReservationNotes, voidStayPayment } from "@/server/st/reservations";
import { sendHostMessage, updateGuest } from "@/server/st/guests";
import { receiveDeposit, reissueAgreement, settleDeposit, updateAgreementTerms } from "@/server/st/stay-ops";
import { changeChecklist, changeTask, createTask, updateTask } from "@/server/st/tasks";

/**
 * Short-term module server actions. Each checks the session and ids here; the services
 * validate input with zod, check the permission and property scope, and audit.
 */

const id = z.string().min(1).max(50);
const plain = z.record(z.string(), z.unknown());

async function session() {
  const ctx = await getStaffContext();
  if (!ctx) throw new UnauthenticatedError();
  const { ip } = await requestMeta();
  return { ctx, ip };
}

async function run(message: string, fn: (s: Awaited<ReturnType<typeof session>>) => Promise<string | void>): Promise<FormState> {
  try {
    const s = await session();
    const newId = await fn(s);
    revalidatePath("/st", "layout");
    return { ok: true, message, values: newId ? { id: newId } : undefined };
  } catch (e) {
    return toFormState(e);
  }
}

/** For changes that also email the guest: what was saved, then whether the email really went. */
async function runEmailing(done: string, sent: string, fn: (s: Awaited<ReturnType<typeof session>>) => Promise<{ id?: string; emailed: boolean | null }>): Promise<FormState> {
  let emailed: boolean | null = null;
  const r = await run(done, async (s) => {
    const x = await fn(s);
    emailed = x.emailed;
    return x.id;
  });
  if (!r.ok || emailed === null) return r;
  return emailed ? { ...r, message: `${done} ${sent}` } : { ...r, warn: true, message: `${done} The email to the guest didn't go out. It can be sent again from Admin → Email, or contact them another way.` };
}

const nullableId = id.nullable();

// ── Listings ──
// ── Booking page on the unit (D-085) ──
async function runUnit(message: string, fn: (s: Awaited<ReturnType<typeof session>>) => Promise<unknown>): Promise<FormState> {
  const r = await run(message, async (x) => void (await fn(x)));
  if (r.ok) revalidatePath("/lt", "layout");
  return r;
}
export async function saveBookingPageAction(unitId: string, input: unknown) {
  return runUnit("Booking page saved.", ({ ctx, ip }) => saveBookingPage(ctx, id.parse(unitId), plain.parse(input) as never, ip));
}
export async function bookingVisibleAction(unitId: string, visible: boolean) {
  const v = z.boolean().parse(visible);
  return runUnit(v ? "Now showing on the booking site." : "Hidden from the booking site.", ({ ctx, ip }) => setBookingVisible(ctx, id.parse(unitId), v, ip));
}
export async function addPhotosAction(unitId: string, form: FormData) {
  return runUnit("Photos added.", ({ ctx, ip }) => addPhotos(ctx, id.parse(unitId), form.getAll("photos"), ip));
}
export async function changePhotoAction(unitId: string, photoId: string, op: string) {
  const o = z.enum(["first", "up", "down", "delete"]).parse(op);
  return runUnit(o === "delete" ? "Photo removed." : "Photo moved.", ({ ctx, ip }) => changePhoto(ctx, id.parse(unitId), id.parse(photoId), { op: o }, ip));
}

const statusMessages = { publish: "Listing published.", pause: "Listing paused.", unpublish: "Listing moved back to draft.", archive: "Listing archived." } as const;
export async function listingStatusAction(listingId: string, op: keyof typeof statusMessages) {
  const o = z.enum(["publish", "pause", "unpublish", "archive"]).parse(op);
  return run(statusMessages[o], ({ ctx, ip }) => setListingStatus(ctx, id.parse(listingId), { op: o }, ip));
}

export async function saveFeeAction(listingId: string, feeId: string | null, input: unknown) {
  return run(feeId ? "Fee saved." : "Fee added.", ({ ctx, ip }) => saveFee(ctx, id.parse(listingId), nullableId.parse(feeId), plain.parse(input) as never, ip));
}
export async function deleteFeeAction(listingId: string, feeId: string) {
  return run("Fee removed.", ({ ctx, ip }) => deleteFee(ctx, id.parse(listingId), id.parse(feeId), ip));
}
export async function saveTaxAction(listingId: string, taxId: string | null, input: unknown) {
  return run(taxId ? "Tax saved." : "Tax added.", ({ ctx, ip }) => saveTax(ctx, id.parse(listingId), nullableId.parse(taxId), plain.parse(input) as never, ip));
}
export async function deleteTaxAction(listingId: string, taxId: string) {
  return run("Tax removed.", ({ ctx, ip }) => deleteTax(ctx, id.parse(listingId), id.parse(taxId), ip));
}

/** Price check on the listing page: returns the quote, or form errors. */
export async function checkPriceAction(listingId: string, input: unknown): Promise<FormState & { quote?: Quote }> {
  try {
    const { ctx } = await session();
    const quote = await checkPrice(ctx, id.parse(listingId), plain.parse(input) as never);
    return { ok: true, quote };
  } catch (e) {
    return toFormState(e);
  }
}

// ── Rates ──
export async function savePolicyAction(policyId: string | null, input: unknown) {
  return run(policyId ? "Policy saved." : "Policy added.", ({ ctx, ip }) => savePolicy(ctx, nullableId.parse(policyId), plain.parse(input) as never, ip));
}

// ── Prices on a unit (D-085) ──
export async function savePriceSettingsAction(unitId: string, input: unknown) {
  return runUnit("Prices saved.", ({ ctx, ip }) => savePriceSettings(ctx, id.parse(unitId), plain.parse(input) as never, ip));
}
export async function savePriceRangeAction(unitId: string, rangeId: string | null, input: unknown) {
  return runUnit(rangeId ? "Price changed." : "Price added.", ({ ctx, ip }) => savePriceRange(ctx, id.parse(unitId), nullableId.parse(rangeId), plain.parse(input) as never, ip));
}
export async function deletePriceRangesAction(unitId: string, rangeIds: string[]) {
  return runUnit("Prices removed.", ({ ctx, ip }) => deletePriceRanges(ctx, id.parse(unitId), z.array(id).parse(rangeIds), ip));
}
export async function fillPriceRangesAction(unitId: string, input: unknown): Promise<FormState> {
  try {
    const { ctx, ip } = await session();
    const r = await fillPriceRanges(ctx, id.parse(unitId), plain.parse(input) as never, ip);
    revalidatePath("/lt", "layout");
    revalidatePath("/st", "layout");
    const parts = [`${r.added} ${r.added === 1 ? "price" : "prices"} added`, r.replaced ? `${r.replaced} replaced` : null, r.skipped ? `${r.skipped} skipped because those dates already have a price` : null].filter(Boolean);
    return { ok: true, message: parts.join(", ") + "." };
  } catch (e) {
    return toFormState(e);
  }
}

// ── Calendar ──
export async function createBlockAction(input: unknown) {
  return run("Nights blocked.", async ({ ctx, ip }) => (await createBlock(ctx, plain.parse(input) as never, ip)).id);
}
export async function releaseBlockAction(blockId: string) {
  return run("Nights released.", ({ ctx, ip }) => releaseBlock(ctx, id.parse(blockId), ip));
}

// ── Reservations ──
/** Live price on the New reservation form. */
export async function operatorQuoteAction(input: unknown): Promise<FormState & { quote?: Quote; free?: boolean }> {
  try {
    const { ctx } = await session();
    const r = await operatorQuote(ctx, plain.parse(input));
    return { ok: true, quote: r.quote, free: r.free };
  } catch (e) {
    return toFormState(e);
  }
}

export async function createReservationAction(input: unknown) {
  return runEmailing("Reservation created.", "The guest was emailed.", ({ ctx, ip }) => createReservation(ctx, plain.parse(input) as never, ip));
}

const opMessages = { approve: "Request accepted.", decline: "Request declined.", check_in: "Checked in.", check_out: "Checked out.", no_show: "Marked as a no-show. The nights are open again.", cancel: "Reservation cancelled. The nights are open again." } as const;
export async function reservationOpAction(reservationId: string, input: { op: keyof typeof opMessages; reason?: string; notifyGuest?: boolean; total?: string }) {
  const op = z.enum(["approve", "decline", "check_in", "check_out", "no_show", "cancel"]).parse(input?.op);
  return runEmailing(opMessages[op], "The guest was emailed.", ({ ctx, ip }) => changeReservation(ctx, id.parse(reservationId), plain.parse(input) as never, ip));
}

export async function reservationNotesAction(reservationId: string, input: unknown) {
  return run("Notes saved.", ({ ctx, ip }) => updateReservationNotes(ctx, id.parse(reservationId), plain.parse(input), ip));
}

export async function recordStayPaymentAction(reservationId: string, input: unknown) {
  return run("Payment recorded.", async ({ ctx, ip }) => (await recordStayPayment(ctx, id.parse(reservationId), plain.parse(input) as never, ip)).id);
}

export async function keepReservationHoldAction(reservationId: string) {
  return run("Hold kept. This stay won't be released automatically.", ({ ctx, ip }) => keepReservationHold(ctx, id.parse(reservationId), ip));
}

export async function voidStayPaymentAction(paymentId: string, input: unknown) {
  return run("Payment voided.", ({ ctx, ip }) => voidStayPayment(ctx, id.parse(paymentId), plain.parse(input), ip));
}

// ── Guests and messages ──
export async function updateGuestAction(guestId: string, input: unknown) {
  return run("Guest saved.", ({ ctx, ip }) => updateGuest(ctx, id.parse(guestId), plain.parse(input) as never, ip));
}

export async function sendHostMessageAction(conversationId: string, input: unknown) {
  return runEmailing("Message posted on their trip page.", "The guest was emailed.", ({ ctx, ip }) => sendHostMessage(ctx, id.parse(conversationId), plain.parse(input) as never, ip));
}

// ───────────────────────── Agreements, deposits, tasks ─────────────────────────

export async function reissueAgreementAction(reservationId: unknown) {
  return run("New agreement issued. The guest signs it on their trip page.", async ({ ctx, ip }) => reissueAgreement(ctx, id.parse(reservationId), ip));
}

export async function agreementTermsAction(input: unknown) {
  return run("Agreement wording saved. New agreements use it.", async ({ ctx, ip }) => updateAgreementTerms(ctx, plain.parse(input) as never, ip));
}

export async function receiveDepositAction(reservationId: unknown, input: unknown) {
  return run("Deposit recorded as received.", async ({ ctx, ip }) => receiveDeposit(ctx, id.parse(reservationId), plain.parse(input) as never, ip));
}

export async function settleDepositAction(reservationId: unknown, input: unknown) {
  return run("Deposit settled.", async ({ ctx, ip }) => settleDeposit(ctx, id.parse(reservationId), plain.parse(input) as never, ip));
}

export async function createTaskAction(input: unknown) {
  return run("Task created.", async ({ ctx, ip }) => createTask(ctx, plain.parse(input) as never, ip));
}

export async function updateTaskAction(taskId: unknown, input: unknown) {
  return run("Task saved.", async ({ ctx, ip }) => updateTask(ctx, id.parse(taskId), plain.parse(input) as never, ip));
}

const TASK_OP_MESSAGES = { start: "Task started.", done: "Task done.", cancel: "Task cancelled.", reopen: "Task reopened.", take: "Task is yours." } as const;
export async function taskOpAction(taskId: unknown, input: unknown) {
  const op = z.object({ op: z.enum(["start", "done", "cancel", "reopen", "take"]) }).safeParse(input);
  return run(op.success ? TASK_OP_MESSAGES[op.data.op] : "Saved.", async ({ ctx, ip }) => changeTask(ctx, id.parse(taskId), plain.parse(input) as never, ip));
}

export async function checklistAction(taskId: unknown, input: unknown) {
  return run("Checklist saved.", async ({ ctx }) => changeChecklist(ctx, id.parse(taskId), plain.parse(input) as never));
}
