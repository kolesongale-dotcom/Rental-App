"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requestMeta } from "@/lib/request";
import { toFormState } from "@/server/action-result";
import { canSendNow } from "@/lib/mail";
import { findTrip, previewStay, requestQuote, reserve, sendGuestMessage, tripReservationId } from "@/server/stay/site";
import { guestAccess, guestSignOut, saveTripToAccount } from "@/server/stay/accounts";
import { getGuestAccount } from "@/lib/auth/guest-session";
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
    const meta = await requestMeta();
    const raw = plain.parse(input);
    const r = await reserve(token.parse(quoteToken), raw as never, meta.ip);
    const path = new URL(r.tripUrl).pathname;
    // Optional account (D-085): the request is made either way; saving it to an account is extra.
    let note = "";
    try {
      const me = await getGuestAccount();
      if (me) await saveTripToAccount(r.id, me.accountId);
      else if (typeof raw.password === "string" && raw.password) await saveTripToAccount(r.id, await guestAccess({ email: String(raw.email ?? ""), password: raw.password, mode: "create" }, meta));
    } catch (e) {
      note = ` It wasn't saved to an account: ${toFormState(e).errors?.password ?? toFormState(e).errors?.form ?? "please try again from your trip page"}`;
    }
    return { ok: true, message: `Request sent.${note}`, values: { path } };
  } catch (e) {
    return toFormState(e);
  }
}

export async function guestAccessAction(input: unknown, tripLinkToken?: string): Promise<FormState> {
  try {
    const meta = await requestMeta();
    const accountId = await guestAccess(plain.parse(input) as never, meta);
    if (tripLinkToken) {
      const id = await tripReservationId(token.parse(tripLinkToken));
      if (id) await saveTripToAccount(id, accountId);
      revalidatePath(`/stay/trips/${tripLinkToken}`);
    }
    return { ok: true, message: tripLinkToken ? "Saved to your account." : "Signed in." };
  } catch (e) {
    return toFormState(e);
  }
}

export async function saveTripAction(tripLinkToken: string): Promise<FormState> {
  try {
    const me = await getGuestAccount();
    if (!me) return { ok: false, errors: { form: "Sign in first." } };
    const id = await tripReservationId(token.parse(tripLinkToken));
    if (!id) return { ok: false, errors: { form: "This trip link isn't valid." } };
    await saveTripToAccount(id, me.accountId);
    return { ok: true, message: "Saved to your account." };
  } catch (e) {
    return toFormState(e);
  }
}

export async function guestSignOutAction(): Promise<FormState> {
  await guestSignOut();
  return { ok: true, message: "Signed out." };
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
    // The same for every code, so it says nothing about which ones exist.
    if (!(await canSendNow())) return { errors: { form: "Email isn't working right now, so we can't send your link. Please contact us." } };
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
