import "server-only";
import nodemailer from "nodemailer";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import type { Prisma } from "@/generated/prisma/client";
import { gmailDriver, gmailStatus } from "./gmail";

export type MailMessage = { to: string; subject: string; text: string; html: string; template: string };

export interface MailDriver {
  readonly name: string;
  send(message: MailMessage, from: string, replyTo?: string): Promise<void>;
}

/** Dev driver: prints the message (including links) to the server log. */
const logDriver: MailDriver = {
  name: "log",
  async send(m, from) {
    console.info(
      `\n──── mail (${m.template}) ────\nFrom: ${from}\nTo: ${m.to}\nSubject: ${m.subject}\n\n${m.text}\n────────────────────────\n`,
    );
  },
};

/** Test driver: keeps messages in memory so tests can read links. */
export const memoryOutbox: MailMessage[] = [];
const memoryDriver: MailDriver = {
  name: "memory",
  async send(m) {
    memoryOutbox.push(m);
  },
};

let smtp: MailDriver | null = null;
function smtpDriver(): MailDriver {
  if (smtp) return smtp;
  const e = env();
  if (!e.SMTP_HOST) throw new Error("MAIL_DRIVER=smtp needs SMTP_HOST");
  const transport = nodemailer.createTransport({
    host: e.SMTP_HOST,
    port: e.SMTP_PORT,
    secure: e.SMTP_SECURE,
    auth: e.SMTP_USER ? { user: e.SMTP_USER, pass: e.SMTP_PASSWORD } : undefined,
  });
  smtp = {
    name: "smtp",
    async send(m, from, replyTo) {
      await transport.sendMail({ from, to: m.to, replyTo, subject: m.subject, text: m.text, html: m.html });
    },
  };
  return smtp;
}

/** Resend (resend.com): plain HTTPS, so it works where outgoing SMTP is blocked (D-077). */
const resendDriver: MailDriver = {
  name: "resend",
  async send(m, from, replyTo) {
    const key = env().RESEND_API_KEY;
    if (!key) throw new Error("MAIL_DRIVER=resend needs RESEND_API_KEY");
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [m.to], subject: m.subject, text: m.text, html: m.html, ...(replyTo ? { reply_to: replyTo } : {}) }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Resend answered ${res.status}: ${(await res.text().catch(() => "")).slice(0, 300)}`);
  },
};

function driver(): MailDriver {
  switch (env().MAIL_DRIVER) {
    case "smtp":
      return smtpDriver();
    case "resend":
      return resendDriver;
    case "gmail":
      return gmailDriver;
    case "memory":
      return memoryDriver;
    default:
      return logDriver;
  }
}

/** D-084: an email to a tenant or a guest's stay also lands in the app once it is sent. */
export type MailCopy = { tenantId: string; href?: string } | { reservationId: string; href?: string };
type Copy = { companyId: string | null; tenantId: string | null; reservationId: string | null; href: string | null };

const copyColumns = (c?: MailCopy) => ({
  copyTenantId: c && "tenantId" in c ? c.tenantId : null,
  copyReservationId: c && "reservationId" in c ? c.reservationId : null,
  copyHref: c?.href ?? null,
});

/**
 * Send one email and record it in OutboundEmail: subject and status only, because bodies carry
 * links. The body is kept only if a tenant or guest email fails, so staff can send it again (D-088).
 * Emails without a company (sign-in links) never keep one.
 */
export async function sendMail(message: MailMessage, opts: { companyId?: string | null; copy?: MailCopy; reminderKey?: string } = {}): Promise<boolean> {
  const d = driver();
  const row = await db.outboundEmail.create({
    data: { companyId: opts.companyId ?? null, reminderKey: opts.reminderKey ?? null, to: message.to, subject: message.subject, template: message.template, driver: d.name, ...copyColumns(opts.copy) },
  });
  const c = copyColumns(opts.copy);
  return deliver(row.id, message, undefined, { companyId: opts.companyId ?? null, tenantId: c.copyTenantId, reservationId: c.copyReservationId, href: c.copyHref });
}

/**
 * The email as an in-app notice: no greeting and no links (they can carry secrets), and
 * "the button below" points back at the email.
 */
export function inAppText(text: string) {
  return text
    .trim()
    .split(/\n{2,}/)
    .filter((para, i) => !(i === 0 && /^Hi .*,$/.test(para.trim())))
    .map((para) =>
      para
        .replace(/https?:\/\/\S+/g, "")
        .replace(/ (with|use) the (link|button) below\./gi, " $1 the $2 in the email.")
        .replace(/Use the button below\./g, "Use the button in the email.")
        .split("\n")
        .map((l) => l.trimEnd())
        .filter((l) => l && !/:$/.test(l))
        .join("\n"),
    )
    .filter(Boolean)
    .join("\n\n");
}

async function saveCopy(c: Copy, message: MailMessage) {
  if (!c.companyId || (!c.tenantId && !c.reservationId)) return;
  try {
    await db.notification.create({
      data: {
        companyId: c.companyId,
        audience: c.tenantId ? "tenant" : "guest",
        tenantId: c.tenantId,
        reservationId: c.tenantId ? null : c.reservationId,
        kind: `email_${message.template}`,
        title: message.subject,
        body: inAppText(message.text),
        href: c.href,
        emailed: true,
      },
    });
  } catch (e) {
    console.error("[mail] in-app copy failed", e);
  }
}

/** Staff notices are already under the bell, and a test can just be repeated. */
const canResend = (template: string, companyId?: string | null) => !!companyId && template !== "test" && !template.startsWith("staff_");

/** Whether an email really went out: the "log" driver only prints it on the server. */
export const reallySent = (ok: boolean) => ok && env().MAIL_DRIVER !== "log";

async function deliver(rowId: string, message: MailMessage, decidedById?: string, copy?: Copy): Promise<boolean> {
  const d = driver();
  const row = { id: rowId };
  try {
    await d.send(message, env().MAIL_FROM, env().MAIL_REPLY_TO || undefined);
    await db.outboundEmail.update({ where: { id: row.id }, data: { status: "sent", sentAt: new Date(), error: null, driver: d.name, heldText: null, heldHtml: null, ...(decidedById ? { decidedById } : {}) } });
    if (copy) await saveCopy(copy, message);
    return true;
  } catch (err) {
    const keep = canResend(message.template, copy?.companyId);
    await db.outboundEmail.update({
      where: { id: row.id },
      data: { status: "failed", driver: d.name, heldText: keep ? message.text : null, heldHtml: keep ? message.html : null, error: String(err instanceof Error ? err.message : err).slice(0, 500), ...(decidedById ? { decidedById } : {}) },
    });
    console.error("sendMail failed", err);
    if (copy?.companyId) await mailFailed(copy.companyId, rowId, message);
    return false;
  }
}

/** D-084: tell staff an email didn't go (in the app only, so this never loops). */
async function mailFailed(companyId: string, rowId: string, message: MailMessage) {
  try {
    const { notifyStaff } = await import("@/server/notify-staff");
    await notifyStaff({
      companyId,
      propertyId: null,
      kind: "email_failed",
      subject: `An email couldn't be sent to ${message.to}`,
      lines: [`"${message.subject}" didn't go out. ${canResend(message.template, companyId) ? "Admin → Email shows why, and lets you send it again." : "The reason is in Admin → Email, in the log."}`],
      path: "/admin/email",
      action: "Open Admin → Email",
      dedupeKey: `email_failed:${rowId}`,
    });
  } catch (e) {
    console.error("[mail] failure notice", e);
  }
}

/** Keep an email in the Outbox for staff to review (D-077). Nothing is sent yet. */
export async function holdMail(message: MailMessage, companyId: string, reminderKey?: string, copy?: MailCopy) {
  const row = await db.outboundEmail.create({
    data: { companyId, reminderKey: reminderKey ?? null, to: message.to, subject: message.subject, template: message.template, driver: driver().name, status: "held", heldText: message.text, heldHtml: message.html, ...copyColumns(copy) },
    select: { id: true },
  });
  return row.id;
}

/** Emails staff can still send: waiting for review, or failed with the text kept. */
const SENDABLE = { OR: [{ status: "held" }, { status: "failed", heldText: { not: null } }] } satisfies Prisma.OutboundEmailWhereInput;

/**
 * Send a held or failed email, optionally with an edited subject and text (the HTML is rebuilt from the
 * edited text). Claimed first, so two clicks never send it twice. Returns null if there is nothing to send.
 */
export async function sendHeldMail(id: string, companyId: string, by: string, edit?: { subject: string; text: string }) {
  const row = await db.outboundEmail.findFirst({ where: { id, companyId, ...SENDABLE } });
  if (!row) return null;
  const claimed = await db.outboundEmail.updateMany({ where: { id, status: row.status, heldText: { not: null } }, data: { status: "queued", subject: edit?.subject ?? row.subject, heldText: null, heldHtml: null } });
  if (claimed.count !== 1) return null;
  const text = edit?.text ?? row.heldText ?? "";
  const html = edit ? plainHtml(text) : (row.heldHtml ?? plainHtml(text));
  const ok = await deliver(id, { to: row.to, subject: edit?.subject ?? row.subject, template: row.template, text, html }, by, {
    companyId: row.companyId,
    tenantId: row.copyTenantId,
    reservationId: row.copyReservationId,
    href: row.copyHref,
  });
  if (ok && row.reminderKey) await db.reminderLog.updateMany({ where: { dedupeKey: row.reminderKey }, data: { delivered: true } });
  return ok;
}

export async function discardHeldMail(id: string, companyId: string, by: string) {
  const r = await db.outboundEmail.updateMany({ where: { id, companyId, ...SENDABLE }, data: { status: "discarded", heldText: null, heldHtml: null, decidedById: by } });
  return r.count === 1;
}

const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function plainHtml(text: string) {
  const paras = text
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#3f3f46">${escHtml(p).replace(/\n/g, "<br>").replace(/(https:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')}</p>`);
  return `<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;padding:24px">${paras.join("")}</body></html>`;
}

/** Failed emails keep their text for 30 days (run by the cleanup job). */
export async function forgetOldFailedMail(now = new Date()) {
  const r = await db.outboundEmail.updateMany({ where: { status: "failed", heldText: { not: null }, createdAt: { lt: new Date(now.getTime() - 30 * 86_400_000) } }, data: { heldText: null, heldHtml: null } });
  return r.count;
}

/** False only when mail can't go out right now, so nothing is tried (and lost) needlessly. */
export async function canSendNow() {
  return env().MAIL_DRIVER !== "gmail" || !!(await gmailStatus()).working;
}

/** What the Admin → Email page shows: never a secret. */
export async function mailSetup() {
  const e = env();
  const gmail = e.MAIL_DRIVER === "gmail" ? await gmailStatus() : null;
  const missing: string[] = [];
  if (e.MAIL_DRIVER === "smtp" && !e.SMTP_HOST) missing.push("SMTP_HOST");
  if (e.MAIL_DRIVER === "smtp" && e.SMTP_USER && !e.SMTP_PASSWORD) missing.push("SMTP_PASSWORD");
  if (e.MAIL_DRIVER === "resend" && !e.RESEND_API_KEY) missing.push("RESEND_API_KEY");
  if (e.MAIL_DRIVER === "gmail" && !e.GOOGLE_CLIENT_ID) missing.push("GOOGLE_CLIENT_ID");
  if (e.MAIL_DRIVER === "gmail" && !e.GOOGLE_CLIENT_SECRET) missing.push("GOOGLE_CLIENT_SECRET");
  if (/example\.com/i.test(e.MAIL_FROM) && (e.MAIL_DRIVER === "smtp" || e.MAIL_DRIVER === "resend")) missing.push("MAIL_FROM");
  return {
    driver: e.MAIL_DRIVER,
    sendsForReal: e.MAIL_DRIVER === "smtp" || e.MAIL_DRIVER === "resend" || !!gmail?.working,
    from: gmail ? (gmail.from ?? "Not connected yet") : e.MAIL_FROM,
    gmail,
    replyTo: e.MAIL_REPLY_TO || null,
    smtpHost: e.MAIL_DRIVER === "smtp" ? (e.SMTP_HOST ?? null) : null,
    missing,
  };
}
