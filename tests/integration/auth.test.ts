import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { memoryOutbox } from "@/lib/mail";
import { contextFromToken, STAFF_COOKIE } from "@/lib/auth/session";
import { acceptInvitation, login, requestPasswordReset, resetPassword } from "@/server/auth";
import { disableUser, inviteUser } from "@/server/admin/users";
import { loginAction } from "@/app/(auth)/actions";
import { POST as cron } from "@/app/api/cron/[job]/route";
import { jar } from "../support/setup";
import { buildWorld, PASSWORD, signIn } from "../support/fixtures";

let w: Awaited<ReturnType<typeof buildWorld>>;
const meta = { ip: "198.51.100.1", userAgent: "vitest" };
const linkToken = (text: string, path: string) => new RegExp(`${path}/([A-Za-z0-9_-]+)`).exec(text)?.[1] ?? "";

beforeEach(async () => {
  w = await buildWorld();
  memoryOutbox.length = 0;
});

describe("login", () => {
  it("signs in with the right password and sets an httpOnly session cookie", async () => {
    expect(await login({ email: "owner@test.dev", password: PASSWORD, remember: false, ...meta })).toEqual({ ok: true });
    const token = jar.get(STAFF_COOKIE);
    expect(token).toBeTruthy();
    const ctx = await contextFromToken(token);
    expect(ctx?.userId).toBe(w.owner.id);
    // only the hash is stored
    expect(await db.session.count({ where: { tokenHash: token } })).toBe(0);
    expect(await db.auditLog.count({ where: { action: "auth.login", actorId: w.owner.id } })).toBe(1);
  });

  it("rejects a wrong password and an unknown email the same way", async () => {
    expect(await login({ email: "owner@test.dev", password: "wrong-password", remember: false, ...meta })).toEqual({ ok: false, reason: "invalid" });
    expect(await login({ email: "nobody@test.dev", password: "wrong-password", remember: false, ...meta })).toEqual({ ok: false, reason: "invalid" });
  });

  it("rate-limits repeated attempts for one email", async () => {
    for (let i = 0; i < 10; i++) await login({ email: "manager@test.dev", password: "nope-nope-nope", remember: false, ...meta });
    const r = await login({ email: "manager@test.dev", password: PASSWORD, remember: false, ...meta });
    expect(r).toMatchObject({ ok: false, reason: "throttled" });
  });

  it("locks the account after 10 wrong passwords from different IPs", async () => {
    for (let i = 0; i < 10; i++) {
      await db.rateLimit.deleteMany();
      await login({ email: "manager@test.dev", password: "nope-nope-nope", remember: false, ip: `10.0.0.${i}`, userAgent: null });
    }
    await db.rateLimit.deleteMany();
    const r = await login({ email: "manager@test.dev", password: PASSWORD, remember: false, ip: "10.0.1.1", userAgent: null });
    expect(r).toMatchObject({ ok: false, reason: "locked" });
  });

  it("the login action validates input with zod and redirects on success", async () => {
    const bad = new FormData();
    bad.set("email", "not-an-email");
    bad.set("password", "");
    const state = await loginAction({}, bad);
    expect(state.errors?.email).toBeTruthy();

    const good = new FormData();
    good.set("email", "OWNER@test.dev ");
    good.set("password", PASSWORD);
    good.set("next", "//evil.example/steal");
    const err = await loginAction({}, good).catch((e) => e);
    expect(String(err.digest)).toContain("NEXT_REDIRECT");
    expect(String(err.digest)).toContain(";/;"); // open redirect blocked: goes to "/"
  });

  it("disabled users cannot log in and lose their sessions", async () => {
    const { token } = await signIn(w.managerA.id);
    const { ctx: owner } = await signIn(w.owner.id);
    await disableUser(owner, w.managerA.id);
    expect(await contextFromToken(token)).toBeNull();
    expect(await login({ email: "manager@test.dev", password: PASSWORD, remember: false, ...meta })).toMatchObject({ ok: false, reason: "invalid" });
  });
});

describe("password reset", () => {
  it("emails a one-time link that sets a new password and signs out other sessions", async () => {
    const { token: oldSession } = await signIn(w.managerA.id);
    await requestPasswordReset("manager@test.dev", meta.ip);
    expect(memoryOutbox).toHaveLength(1);
    const token = linkToken(memoryOutbox[0].text, "/reset-password");
    expect(token).toHaveLength(43);
    expect(await resetPassword(token, "a-brand-new-password", meta.ip)).toBe(true);
    expect(await resetPassword(token, "another-password-x", meta.ip)).toBe(false); // single use
    expect(await contextFromToken(oldSession)).toBeNull();
    expect(await login({ email: "manager@test.dev", password: "a-brand-new-password", remember: false, ...meta })).toEqual({ ok: true });
    expect(await db.outboundEmail.findFirst()).toMatchObject({ template: "password_reset", status: "sent" });
  });

  it("does not reveal whether an email exists", async () => {
    expect(await requestPasswordReset("ghost@test.dev", meta.ip)).toEqual({ throttled: false });
    expect(memoryOutbox).toHaveLength(0);
  });

  it("expired links do not work", async () => {
    await requestPasswordReset("manager@test.dev", meta.ip);
    const token = linkToken(memoryOutbox[0].text, "/reset-password");
    await db.passwordReset.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await resetPassword(token, "a-brand-new-password", meta.ip)).toBe(false);
  });
});

describe("invitations", () => {
  it("invite → accept sets the password, activates the user and signs them in", async () => {
    const { ctx: owner } = await signIn(w.owner.id);
    await inviteUser(owner, { name: "Nia New", email: "nia@test.dev", roleId: w.roles.staff, propertyIds: [w.propA.id] });
    const user = await db.user.findUniqueOrThrow({ where: { email: "nia@test.dev" } });
    expect(user.status).toBe("invited");
    const token = linkToken(memoryOutbox[0].text, "/invite");
    jar.clear();
    expect(await acceptInvitation(token, { name: "Nia New", password: "nias-password-1", ...meta })).toBe(true);
    expect(await acceptInvitation(token, { name: "Nia New", password: "nias-password-1", ...meta })).toBe(false);
    const ctx = await contextFromToken(jar.get(STAFF_COOKIE));
    expect(ctx?.email).toBe("nia@test.dev");
    expect(ctx?.propertyScope).toEqual({ all: false, ids: [w.propA.id] });
  });
});

describe("cron endpoint", () => {
  it("needs the secret", async () => {
    const bad = await cron(new NextRequest("http://localhost/api/cron/cleanup", { method: "POST", headers: { authorization: "Bearer nope" } }), {
      params: Promise.resolve({ job: "cleanup" }),
    });
    expect(bad.status).toBe(401);
    const ok = await cron(
      new NextRequest("http://localhost/api/cron/cleanup", { method: "POST", headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }),
      { params: Promise.resolve({ job: "cleanup" }) },
    );
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ job: "cleanup", skipped: false });
  });
});
