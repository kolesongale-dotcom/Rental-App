import "server-only";
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import nodemailer from "nodemailer";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import type { MailDriver, MailMessage } from "./index";

/**
 * Sending from a Gmail account (D-087). Staff connect it once in Admin → Email; Google gives a
 * long-lived refresh token, which is stored encrypted and swapped for short-lived access tokens.
 * Everything goes over HTTPS, so it works where a host blocks email ports. The only permission
 * asked for is to send: the app can't read the mailbox.
 */

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";
export const SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
const ID = "gmail";
const TIMEOUT_MS = 15_000;

/** A problem to show staff as it is: never holds a token or secret. */
export class GmailError extends Error {}
/** Google (or the saved token) says the connection itself no longer works. */
class GmailBrokenError extends GmailError {}

// ───────────────────────── Encryption ─────────────────────────

const key = () => Buffer.from(hkdfSync("sha256", env().SESSION_SECRET, "", "gmail-refresh-token", 32));

function seal(text: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url");
}

function unseal(sealed: string) {
  try {
    const b = Buffer.from(sealed, "base64url");
    const d = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12), { authTagLength: 16 });
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  } catch {
    throw new GmailBrokenError("The saved Gmail connection can't be read, probably because SESSION_SECRET changed. Connect Gmail again.");
  }
}

// ───────────────────────── Connecting ─────────────────────────

export const gmailRedirectUri = () => `${env().APP_URL.replace(/\/+$/, "")}/api/mail/google/callback`;

function client() {
  const e = env();
  if (e.MAIL_DRIVER !== "gmail" || !e.GOOGLE_CLIENT_ID || !e.GOOGLE_CLIENT_SECRET) {
    throw new GmailError("Gmail isn't set up on the server. It needs MAIL_DRIVER=gmail, GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.");
  }
  return { id: e.GOOGLE_CLIENT_ID, secret: e.GOOGLE_CLIENT_SECRET };
}

/** Google's sign-in page. `state` and `verifier` stay in the browser's cookie and are checked on the way back. */
export function gmailAuthUrl(state: string, verifier: string) {
  const q = new URLSearchParams({
    client_id: client().id,
    redirect_uri: gmailRedirectUri(),
    response_type: "code",
    scope: `openid email ${SEND_SCOPE}`,
    access_type: "offline",
    prompt: "consent select_account",
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  });
  return `${AUTH_URL}?${q}`;
}

type TokenAnswer = { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; id_token?: string; error?: string };

async function askForToken(fields: Record<string, string>): Promise<TokenAnswer> {
  const c = client();
  let res: Response;
  try {
    res = await fetch(TOKEN_URL, { method: "POST", body: new URLSearchParams({ client_id: c.id, client_secret: c.secret, ...fields }), signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new GmailError("Google couldn't be reached. Try again in a minute.");
  }
  const data = (await res.json().catch(() => ({}))) as TokenAnswer;
  if (res.ok && data.access_token) return data;
  if (data.error === "invalid_client" || data.error === "unauthorized_client") throw new GmailBrokenError("Google didn't accept the app's client ID or secret. Check GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.");
  if (data.error === "invalid_grant") throw new GmailBrokenError("Google no longer accepts the Gmail connection. Connect Gmail again.");
  throw new GmailError(`Google answered ${res.status}${data.error ? ` (${data.error})` : ""}. Try again in a minute.`);
}

/** The account that signed in. The token came straight from Google over HTTPS, so its signature needn't be checked. */
function signedInAddress(idToken: string | undefined) {
  try {
    const p = JSON.parse(Buffer.from(idToken!.split(".")[1], "base64url").toString("utf8")) as { aud?: string; email?: string; email_verified?: boolean };
    if (p.aud === client().id && p.email_verified === true && p.email && /^[^\s@<>]+@[^\s@<>]+$/.test(p.email)) return p.email;
  } catch {
    // fall through
  }
  throw new GmailError("Google didn't say which account signed in. Try connecting again.");
}

/** Finish connecting: swap the one-time code for tokens and save the account. */
export async function connectGmail(code: string, verifier: string, by: { companyId: string; userId: string }) {
  let t: TokenAnswer;
  try {
    t = await askForToken({ grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: gmailRedirectUri() });
  } catch (e) {
    if (e instanceof GmailBrokenError && /no longer accepts/.test(e.message)) throw new GmailError("That sign-in has expired. Try connecting again.");
    throw e;
  }
  if (!t.scope?.split(" ").includes(SEND_SCOPE)) throw new GmailError("The app wasn't given permission to send email. Connect again and tick “Send email on your behalf”.");
  if (!t.refresh_token) throw new GmailError("Google didn't give lasting access. Try connecting again.");
  const address = signedInAddress(t.id_token);
  const data = { companyId: by.companyId, address, refreshTokenEnc: seal(t.refresh_token), connectedById: by.userId, connectedAt: new Date(), failedAt: null, lastError: null };
  await db.gmailConnection.upsert({ where: { id: ID }, create: { id: ID, ...data }, update: data });
  access = null;
  return address;
}

/** Forget the account, and ask Google to cancel the app's access. Returns its address, or null if there was none. */
export async function disconnectGmail(companyId: string) {
  const row = await db.gmailConnection.findFirst({ where: { id: ID, companyId } });
  if (!row) return null;
  await db.gmailConnection.deleteMany({ where: { id: ID, companyId } });
  access = null;
  try {
    await fetch(REVOKE_URL, { method: "POST", body: new URLSearchParams({ token: unseal(row.refreshTokenEnc) }), signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    // The app has forgotten the token either way.
  }
  return row.address;
}

const displayName = (c: { name: string; guestSiteName: string | null }) => (c.guestSiteName || c.name).replace(/[\r\n"<>]/g, " ").trim();
const withCompany = { company: { select: { name: true, guestSiteName: true } } } as const;

export async function gmailStatus() {
  const e = env();
  const row = await db.gmailConnection.findUnique({ where: { id: ID }, include: withCompany });
  return {
    configured: !!e.GOOGLE_CLIENT_ID && !!e.GOOGLE_CLIENT_SECRET,
    working: !!row && !row.failedAt && !!e.GOOGLE_CLIENT_ID && !!e.GOOGLE_CLIENT_SECRET,
    address: row?.address ?? null,
    from: row ? `${displayName(row.company)} <${row.address}>` : null,
    problem: row?.failedAt ? (row.lastError ?? "Connect Gmail again.") : null,
    redirectUri: gmailRedirectUri(),
  };
}

// ───────────────────────── Sending ─────────────────────────

/** The current access token, kept in memory only and tied to the saved connection it came from. */
let access: { from: string; token: string; until: number } | null = null;

async function accessToken(refreshTokenEnc: string) {
  if (access && access.from === refreshTokenEnc && access.until > Date.now() + 60_000) return access.token;
  const t = await askForToken({ grant_type: "refresh_token", refresh_token: unseal(refreshTokenEnc) });
  access = { from: refreshTokenEnc, token: t.access_token!, until: Date.now() + (t.expires_in ?? 3600) * 1000 };
  return access.token;
}

/** The finished email, as Gmail wants it. Nodemailer handles encoding and keeps line breaks out of headers. */
async function rawMessage(m: MailMessage, from: { name: string; address: string }, replyTo?: string) {
  const built = await nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "windows" }).sendMail({ from, to: m.to, replyTo, subject: m.subject, text: m.text, html: m.html });
  return (built.message as Buffer).toString("base64url");
}

const post = (raw: string, token: string) =>
  fetch(SEND_URL, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ raw }), signal: AbortSignal.timeout(TIMEOUT_MS) });

export const gmailDriver: MailDriver = {
  name: "gmail",
  async send(m, _from, replyTo) {
    const row = await db.gmailConnection.findUnique({ where: { id: ID }, include: withCompany });
    if (!row) throw new GmailError("Gmail isn't connected. Connect it in Admin → Email.");
    try {
      const raw = await rawMessage(m, { name: displayName(row.company), address: row.address }, replyTo);
      let res = await post(raw, await accessToken(row.refreshTokenEnc));
      if (res.status === 401) {
        // The access token was turned down (nothing was sent): get a new one and try once more.
        access = null;
        res = await post(raw, await accessToken(row.refreshTokenEnc));
      }
      if (!res.ok) {
        const why = ((await res.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message ?? "";
        throw new GmailError(`Gmail answered ${res.status}: ${why.slice(0, 300)}`);
      }
      if (row.failedAt) await db.gmailConnection.updateMany({ where: { id: ID, refreshTokenEnc: row.refreshTokenEnc }, data: { failedAt: null, lastError: null } });
    } catch (e) {
      if (e instanceof GmailBrokenError) await markBroken(row, e.message);
      throw e;
    }
  },
};

/** Record that the connection stopped working, and tell staff once in the app (email can't). */
async function markBroken(row: { companyId: string; address: string; refreshTokenEnc: string; connectedAt: Date }, why: string) {
  access = null;
  // Only the connection that failed: someone may have just reconnected.
  const marked = await db.gmailConnection.updateMany({ where: { id: ID, refreshTokenEnc: row.refreshTokenEnc, failedAt: null }, data: { failedAt: new Date(), lastError: why } });
  if (!marked.count) return;
  const { notifyStaff } = await import("@/server/notify-staff");
  await notifyStaff({
    companyId: row.companyId,
    propertyId: null,
    kind: "email_failed",
    subject: "Gmail stopped working: no email is going out",
    lines: [`The app can't send from ${row.address}. ${why}`, "Until it's fixed, tenants, guests and staff get no email, including password resets."],
    path: "/admin/email",
    action: "Open Admin → Email",
  });
}
