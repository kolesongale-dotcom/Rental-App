import "server-only";
import nodemailer from "nodemailer";
import { db } from "@/lib/db";
import { env } from "@/lib/env";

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
    case "memory":
      return memoryDriver;
    default:
      return logDriver;
  }
}

/**
 * Send one email and record it in OutboundEmail (subject and status only,
 * never the body, because bodies carry one-time links).
 */
export async function sendMail(message: MailMessage, opts: { companyId?: string | null } = {}): Promise<boolean> {
  const d = driver();
  const row = await db.outboundEmail.create({
    data: { companyId: opts.companyId ?? null, to: message.to, subject: message.subject, template: message.template, driver: d.name },
  });
  return deliver(row.id, message);
}

async function deliver(rowId: string, message: MailMessage, decidedById?: string): Promise<boolean> {
  const d = driver();
  const row = { id: rowId };
  try {
    await d.send(message, env().MAIL_FROM, env().MAIL_REPLY_TO || undefined);
    await db.outboundEmail.update({ where: { id: row.id }, data: { status: "sent", sentAt: new Date(), driver: d.name, heldText: null, heldHtml: null, ...(decidedById ? { decidedById } : {}) } });
    return true;
  } catch (err) {
    await db.outboundEmail.update({
      where: { id: row.id },
      data: { status: "failed", driver: d.name, heldText: null, heldHtml: null, error: String(err instanceof Error ? err.message : err).slice(0, 500), ...(decidedById ? { decidedById } : {}) },
    });
    console.error("sendMail failed", err);
    return false;
  }
}

/** Keep an email in the Outbox for staff to review (D-077). Nothing is sent yet. */
export async function holdMail(message: MailMessage, companyId: string, reminderKey?: string) {
  const row = await db.outboundEmail.create({
    data: { companyId, reminderKey: reminderKey ?? null, to: message.to, subject: message.subject, template: message.template, driver: driver().name, status: "held", heldText: message.text, heldHtml: message.html },
    select: { id: true },
  });
  return row.id;
}

/**
 * Send a held email, optionally with an edited subject and text (the HTML is rebuilt from the
 * edited text). Claimed first, so two clicks never send it twice. Returns false if not held.
 */
export async function sendHeldMail(id: string, companyId: string, by: string, edit?: { subject: string; text: string }) {
  const row = await db.outboundEmail.findFirst({ where: { id, companyId, status: "held" } });
  if (!row) return null;
  const claimed = await db.outboundEmail.updateMany({ where: { id, status: "held" }, data: { status: "queued", subject: edit?.subject ?? row.subject, heldText: null, heldHtml: null } });
  if (claimed.count !== 1) return null;
  const text = edit?.text ?? row.heldText ?? "";
  const html = edit ? plainHtml(text) : (row.heldHtml ?? plainHtml(text));
  const ok = await deliver(id, { to: row.to, subject: edit?.subject ?? row.subject, template: row.template, text, html }, by);
  if (ok && row.reminderKey) await db.reminderLog.updateMany({ where: { dedupeKey: row.reminderKey }, data: { delivered: true } });
  return ok;
}

export async function discardHeldMail(id: string, companyId: string, by: string) {
  const r = await db.outboundEmail.updateMany({ where: { id, companyId, status: "held" }, data: { status: "discarded", heldText: null, heldHtml: null, decidedById: by } });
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

/** What the Admin → Email page shows: never a secret. */
export function mailSetup() {
  const e = env();
  const missing: string[] = [];
  if (e.MAIL_DRIVER === "smtp" && !e.SMTP_HOST) missing.push("SMTP_HOST");
  if (e.MAIL_DRIVER === "smtp" && e.SMTP_USER && !e.SMTP_PASSWORD) missing.push("SMTP_PASSWORD");
  if (e.MAIL_DRIVER === "resend" && !e.RESEND_API_KEY) missing.push("RESEND_API_KEY");
  if (/example\.com/i.test(e.MAIL_FROM) && (e.MAIL_DRIVER === "smtp" || e.MAIL_DRIVER === "resend")) missing.push("MAIL_FROM");
  return {
    driver: e.MAIL_DRIVER,
    sendsForReal: e.MAIL_DRIVER === "smtp" || e.MAIL_DRIVER === "resend",
    from: e.MAIL_FROM,
    replyTo: e.MAIL_REPLY_TO || null,
    smtpHost: e.MAIL_DRIVER === "smtp" ? (e.SMTP_HOST ?? null) : null,
    missing,
  };
}
