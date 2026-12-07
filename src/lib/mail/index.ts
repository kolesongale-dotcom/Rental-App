import "server-only";
import nodemailer from "nodemailer";
import { db } from "@/lib/db";
import { env } from "@/lib/env";

export type MailMessage = { to: string; subject: string; text: string; html: string; template: string };

export interface MailDriver {
  readonly name: string;
  send(message: MailMessage, from: string): Promise<void>;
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
    async send(m, from) {
      await transport.sendMail({ from, to: m.to, subject: m.subject, text: m.text, html: m.html });
    },
  };
  return smtp;
}

function driver(): MailDriver {
  switch (env().MAIL_DRIVER) {
    case "smtp":
      return smtpDriver();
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
export async function sendMail(message: MailMessage): Promise<boolean> {
  const d = driver();
  const row = await db.outboundEmail.create({
    data: { to: message.to, subject: message.subject, template: message.template, driver: d.name },
  });
  try {
    await d.send(message, env().MAIL_FROM);
    await db.outboundEmail.update({ where: { id: row.id }, data: { status: "sent", sentAt: new Date() } });
    return true;
  } catch (err) {
    await db.outboundEmail.update({
      where: { id: row.id },
      data: { status: "failed", error: String(err instanceof Error ? err.message : err).slice(0, 500) },
    });
    console.error("sendMail failed", err);
    return false;
  }
}
