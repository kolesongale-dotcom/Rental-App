"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requestMeta } from "@/lib/request";
import { toFormState } from "@/server/action-result";
import { findTrip, previewStay, requestQuote, reserve, sendGuestMessage } from "@/server/stay/site";
import { signAgreement } from "@/server/st/stay-ops";
import type { FormState } from "@/server/validation";

/**
 * Guest site actions. No session of any kind is read here: every call carries a listing
 * slug, a quote token or a trip token, and the services rate-limit per IP.
 */

const plain = z.record(z.string(), z.unknown());
const token = z.string().regex(/^[\w-]{20,100}$/);
const slug = z.string().regex(/^[a-z0-9-]{1,80}$/);

export async function requestQuoteAction(listingSlug: string, input: unknown): Promise<FormState> {
  try {
    const { ip } = await requestMeta();
    const q = await requestQuote(slug.parse(listingSlug), plain.parse(input) as never, ip);
    return { ok: true, message: "Checking out…", values: { token: q.token } };
  } catch (e) {
    return toFormState(e);
  }
}

/** The Contact & Prices box: are these dates free, and roughly what do they cost? */
export async function previewStayAction(listingSlug: string, input: unknown): Promise<FormState> {
  try {
    const { ip } = await requestMeta();
    const p = await previewStay(slug.parse(listingSlug), plain.parse(input) as never, ip);
    return { ok: true, values: Object.fromEntries(Object.entries(p).map(([k, v]) => [k, String(v)])) };
  } catch (e) {
    return toFormState(e);
  }
}

export async function reserveAction(quoteToken: string, input: unknown): Promise<FormState> {
  try {
    const { ip } = await requestMeta();
    const r = await reserve(token.parse(quoteToken), plain.parse(input) as never, ip);
    return { ok: true, message: r.status === "confirmed" ? "You're booked." : "Request sent.", values: { path: new URL(r.tripUrl).pathname } };
  } catch (e) {
    return toFormState(e);
  }
}

export async function guestMessageAction(tripToken: string, input: unknown): Promise<FormState> {
  try {
    const { ip } = await requestMeta();
    const t = token.parse(tripToken);
    await sendGuestMessage(t, plain.parse(input) as never, ip);
    revalidatePath(`/stay/trips/${t}`);
    return { ok: true, message: "Message sent." };
  } catch (e) {
    return toFormState(e);
  }
}

export async function findTripAction(input: unknown): Promise<FormState> {
  try {
    const { ip } = await requestMeta();
    await findTrip(plain.parse(input) as never, ip);
    return { ok: true, message: "Check your email." };
  } catch (e) {
    return toFormState(e);
  }
}

export async function signAgreementAction(tripToken: string, input: unknown): Promise<FormState> {
  try {
    const meta = await requestMeta();
    const t = token.parse(tripToken);
    await signAgreement(t, plain.parse(input) as never, meta);
    revalidatePath(`/stay/trips/${t}`);
    return { ok: true, message: "Signed. Thank you." };
  } catch (e) {
    return toFormState(e);
  }
}
