/**
 * Sending from Gmail (D-087), with Google's servers faked: connecting (state, permission, encryption),
 * sending with replies going elsewhere, a refused token, a dead connection, the Outbox, disconnecting.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.MAIL_DRIVER = "gmail";
  process.env.GOOGLE_CLIENT_ID = "test-client";
  process.env.GOOGLE_CLIENT_SECRET = "test-secret";
  process.env.MAIL_REPLY_TO = "owner-inbox@example.com";
});

import { NextRequest } from "next/server";
import { GET as connectRoute } from "@/app/api/mail/google/connect/route";
import { GET as callbackRoute } from "@/app/api/mail/google/callback/route";
import { db } from "@/lib/db";
import { holdMail, sendMail } from "@/lib/mail";
import { SEND_SCOPE, connectGmail } from "@/lib/mail/gmail";
import { ForbiddenError, type StaffContext } from "@/lib/permissions/context";
import { disconnectGmailAccount, emailOverview, sendAllHeld, sendHeld, sendTestEmail } from "@/server/email-admin";
import { emailConnected } from "@/server/notify-staff";
import { buildWorld, signIn } from "../support/fixtures";

let w: Awaited<ReturnType<typeof buildWorld>>;
let owner: StaffContext;
let ownerToken = "";
let managerToken = "";
let manager: StaffContext;

type Call = { url: string; body: string; auth: string | null };
let calls: Call[] = [];
let tokenAnswer: () => Response;
let sendAnswer: () => Response;
const answer = (body: unknown, status = 200) => Response.json(body, { status });
const idToken = (p: object) => `x.${Buffer.from(JSON.stringify({ aud: "test-client", email: "rentals@gmail.test", email_verified: true, ...p })).toString("base64url")}.y`;
const goodTokens = (over: object = {}) => ({ access_token: "access-1", refresh_token: "refresh-secret", expires_in: 3600, scope: `openid ${SEND_SCOPE}`, id_token: idToken({}), ...over });
const sends = () => calls.filter((c) => c.url.includes("/messages/send"));
const sentText = (i = 0) => Buffer.from(JSON.parse(sends()[i].body).raw, "base64url").toString("utf8");
const mail = (over: object = {}) => ({ to: "tia@example.com", subject: "Rent reminder", template: "test", text: "Hello Tia", html: "<p>Hello Tia</p>", ...over });
const row = () => db.gmailConnection.findUnique({ where: { id: "gmail" } });
const connect = () => connectGmail("code", "verifier", owner);

beforeAll(async () => {
  w = await buildWorld();
  ({ ctx: manager, token: managerToken } = await signIn(w.managerA.id));
  ({ ctx: owner, token: ownerToken } = await signIn(w.owner.id));
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    const c = { url: String(url), body: String(init?.body ?? ""), auth: new Headers(init?.headers).get("authorization") };
    calls.push(c);
    if (c.url.includes("/token")) return tokenAnswer();
    if (c.url.includes("/messages/send")) return sendAnswer();
    if (c.url.includes("/revoke")) return answer({});
    throw new Error(`unexpected request to ${c.url}`);
  });
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(async () => {
  await db.gmailConnection.deleteMany();
  await db.notification.deleteMany();
  tokenAnswer = () => answer(goodTokens());
  sendAnswer = () => answer({ id: "m1" });
  calls = [];
});

const req = (path: string, cookie: string) => new NextRequest(`http://localhost:3100${path}`, { headers: { cookie } });
async function start(token = ownerToken) {
  const res = await connectRoute(req("/api/mail/google/connect", `rp_staff=${token}`));
  return { to: new URL(res.headers.get("location")!), cookie: res.cookies.get("rp_gmail")?.value ?? "", res };
}
const finish = async (query: string, attempt: string, token = ownerToken) =>
  (await callbackRoute(req(`/api/mail/google/callback?${query}`, `rp_staff=${token}; rp_gmail=${attempt}`))).headers.get("location");

describe("connecting", () => {
  it("goes to Google asking only to send, and saves the account encrypted", async () => {
    const s = await start();
    expect(s.to.origin).toBe("https://accounts.google.com");
    expect(s.to.searchParams.get("scope")).toBe(`openid email ${SEND_SCOPE}`);
    expect(s.to.searchParams.get("redirect_uri")).toBe("http://localhost:3100/api/mail/google/callback");
    expect(s.to.searchParams.get("access_type")).toBe("offline");
    expect(s.res.headers.get("set-cookie")).toMatch(/HttpOnly/i);
    expect(await finish(`code=abc&state=${s.to.searchParams.get("state")}`, s.cookie)).toBe("http://localhost:3100/admin/email?gmail=connected");
    expect(new URLSearchParams(calls[0].body).get("code_verifier")).toBe(s.cookie.split(".")[1]);
    const r = (await row())!;
    expect(r).toMatchObject({ address: "rentals@gmail.test", companyId: w.company.id, connectedById: w.owner.id, failedAt: null });
    expect(JSON.stringify(r)).not.toContain("refresh-secret");
    expect(JSON.stringify(await emailOverview(owner))).not.toMatch(/refresh-secret|test-secret|refreshTokenEnc/);
    const log = await db.auditLog.findFirstOrThrow({ where: { action: "email.gmail_connect" } });
    expect(log.meta).toEqual({ address: "rentals@gmail.test" });
  });

  it("refuses an attempt this browser didn't start, and people without company settings", async () => {
    const s = await start();
    expect(await finish("code=abc&state=forged", s.cookie)).toContain("gmail=expired");
    expect(await finish("code=abc&state=", "")).toContain("gmail=expired");
    expect((await start(managerToken)).to.pathname).toBe("/admin/email");
    expect(await finish(`code=abc&state=${s.to.searchParams.get("state")}`, s.cookie, managerToken)).toContain("gmail=failed");
    expect((await start("nobody")).to.pathname).toBe("/login");
    expect(calls).toHaveLength(0);
    expect(await row()).toBeNull();
  });

  it("explains a refusal, a missing permission, and a wrong client secret", async () => {
    const s = await start();
    const state = s.to.searchParams.get("state");
    expect(await finish(`error=access_denied&state=${state}`, s.cookie)).toContain("gmail=cancelled");
    tokenAnswer = () => answer(goodTokens({ scope: "openid" }));
    expect(await finish(`code=abc&state=${state}`, s.cookie)).toContain("gmail=permission");
    tokenAnswer = () => answer({ error: "invalid_client" }, 401);
    expect(await finish(`code=abc&state=${state}`, s.cookie)).toContain("gmail=client");
    tokenAnswer = () => answer(goodTokens({ id_token: idToken({ aud: "someone-else" }) }));
    expect(await finish(`code=abc&state=${state}`, s.cookie)).toContain("gmail=failed");
    expect(await row()).toBeNull();
  });
});

describe("sending", () => {
  it("sends from the Gmail account with replies going to the owner's inbox", async () => {
    await connect();
    calls = [];
    expect(await sendMail(mail({ subject: "Rent – café" }))).toBe(true);
    const text = sentText();
    expect(text).toMatch(/^From: Test Co <rentals@gmail\.test>\r$/m);
    expect(text).toMatch(/^To: tia@example\.com\r$/m);
    expect(text).toMatch(/^Reply-To: owner-inbox@example\.com\r$/m);
    expect(text).toMatch(/^Subject: =\?UTF-8\?/m);
    expect(text).toContain("multipart/alternative");
    expect(sends()[0].auth).toBe("Bearer access-1");
    // The access token is reused while it lasts.
    await sendMail(mail());
    expect(calls.filter((c) => c.url.includes("/token"))).toHaveLength(1);
    expect((await db.outboundEmail.findFirstOrThrow({ orderBy: { createdAt: "desc" } }))).toMatchObject({ status: "sent", driver: "gmail" });
  });

  it("a line break in a subject can't add a header", async () => {
    await connect();
    await sendMail(mail({ subject: "Hi\r\nBcc: spy@example.com" }));
    expect(sentText()).not.toMatch(/^Bcc:/m);
  });

  it("gets a new access token when Google turns one down, and sends once", async () => {
    await connect();
    let n = 0;
    sendAnswer = () => (++n === 1 ? answer({ error: { message: "expired" } }, 401) : answer({ id: "m" }));
    expect(await sendMail(mail())).toBe(true);
    expect(n).toBe(2);
  });

  it("a temporary problem fails that email but keeps the connection", async () => {
    await connect();
    sendAnswer = () => answer({ error: { message: "Rate limit exceeded" } }, 429);
    expect(await sendMail(mail())).toBe(false);
    expect((await db.outboundEmail.findFirstOrThrow({ orderBy: { createdAt: "desc" } })).error).toContain("Rate limit exceeded");
    expect((await row())!.failedAt).toBeNull();
    expect(await emailConnected()).toBe(true);
  });

  it("not connected: the email is recorded as failed, not as sent", async () => {
    expect(await sendMail(mail())).toBe(false);
    expect(await emailConnected()).toBe(false);
    expect((await emailOverview(owner)).setup).toMatchObject({ sendsForReal: false, from: "Not connected yet" });
    await expect(sendTestEmail(owner)).rejects.toThrow(/isn't connected/);
  });
});

describe("a dead connection", () => {
  it("warns staff once, shows on the page, and clears after reconnecting", async () => {
    await connect();
    tokenAnswer = () => answer({ error: "invalid_grant" }, 400);
    await sendMail(mail());
    await sendMail(mail());
    const told = await db.notification.findMany({ where: { userId: w.owner.id, kind: "email_failed", title: { startsWith: "Gmail stopped working" } } });
    expect(told).toHaveLength(1);
    expect((await emailOverview(owner)).setup.gmail).toMatchObject({ working: false, address: "rentals@gmail.test", problem: expect.stringContaining("Connect Gmail again") });
    expect(await emailConnected()).toBe(false);
    tokenAnswer = () => answer(goodTokens());
    await connect();
    expect((await emailOverview(owner)).setup.gmail).toMatchObject({ working: true, problem: null });
    expect(await sendMail(mail())).toBe(true);
  });

  it("a changed SESSION_SECRET (unreadable token) asks for a new connection", async () => {
    await connect();
    await db.gmailConnection.update({ where: { id: "gmail" }, data: { refreshTokenEnc: "AAAA" } });
    expect(await sendMail(mail())).toBe(false);
    expect((await row())!.lastError).toContain("Connect Gmail again");
  });

  it("emails held in the Outbox stay there until Gmail works", async () => {
    const id = await holdMail(mail(), w.company.id);
    await expect(sendHeld(owner, id, { subject: "Rent reminder", text: "Hello Tia" })).rejects.toThrow(/nothing was sent/);
    await expect(sendAllHeld(owner)).rejects.toThrow(/nothing was sent/);
    expect(await db.outboundEmail.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "held", heldText: "Hello Tia" });
    await connect();
    expect(await sendAllHeld(owner)).toEqual({ sent: 1, failed: 0 });
  });
});

describe("disconnecting", () => {
  it("forgets the account and cancels access at Google; only with company settings", async () => {
    await connect();
    await expect(disconnectGmailAccount(manager)).rejects.toBeInstanceOf(ForbiddenError);
    calls = [];
    await disconnectGmailAccount(owner);
    expect(await row()).toBeNull();
    expect(calls[0]).toMatchObject({ url: "https://oauth2.googleapis.com/revoke", body: "token=refresh-secret" });
  });
});
