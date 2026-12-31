import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { canSendNow, discardHeldMail, mailSetup, sendHeldMail, sendMail } from "@/lib/mail";
import { disconnectGmail, gmailRedirectUri } from "@/lib/mail/gmail";
import { authorize } from "@/lib/permissions/authorize";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { ValidationError } from "./errors";

/**
 * Admin → Email (D-077): how mail is set up (never showing a secret), a test send, the Outbox of
 * emails held for review, and this company's recent email log.
 */
export async function emailOverview(ctx: StaffContext) {
  authorize(ctx, "settings.manage");
  const [setup, held, failed, recent, company] = await Promise.all([
    mailSetup(),
    db.outboundEmail.findMany({
      where: { companyId: ctx.companyId, status: "held" },
      orderBy: { createdAt: "asc" },
      take: 200,
      select: { id: true, to: true, subject: true, template: true, heldText: true, createdAt: true },
    }),
    db.outboundEmail.findMany({
      where: { companyId: ctx.companyId, status: "failed", heldText: { not: null } },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: { id: true, to: true, subject: true, heldText: true, error: true, createdAt: true },
    }),
    db.outboundEmail.findMany({
      where: { companyId: ctx.companyId, status: { not: "held" } },
      orderBy: { createdAt: "desc" },
      take: 40,
      select: { id: true, to: true, subject: true, template: true, status: true, driver: true, error: true, createdAt: true },
    }),
    db.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select: { reviewReminders: true } }),
  ]);
  return {
    setup,
    gmailRedirectUri: gmailRedirectUri(),
    reviewReminders: company.reviewReminders,
    me: ctx.email,
    failed: failed.map((h) => ({ id: h.id, to: h.to, subject: h.subject, text: h.heldText ?? "", error: h.error, createdAt: h.createdAt.toISOString() })),
    held: held.map((h) => ({ id: h.id, to: h.to, subject: h.subject, text: h.heldText ?? "", error: null, createdAt: h.createdAt.toISOString() })),
    recent: recent.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
  };
}
export type EmailOverview = Awaited<ReturnType<typeof emailOverview>>;

/** Send a test email to the signed-in person, and say what happened. */
export async function sendTestEmail(ctx: StaffContext, ip?: string) {
  authorize(ctx, "settings.manage");
  const setup = await mailSetup();
  const subject = "Test email from Rentals";
  const text = `This is a test email sent from Admin → Email.\n\nIf you can read this, email is working (sent with "${setup.driver}").\n`;
  const ok = await sendMail({ to: ctx.email, subject, template: "test", text, html: `<p>${text.replace(/\n\n/g, "</p><p>").replace(/\n/g, "")}</p>` }, { companyId: ctx.companyId });
  await audit({ action: "email.test", actorId: ctx.userId, companyId: ctx.companyId, meta: { driver: setup.driver, ok }, ip });
  if (!ok) {
    const row = await db.outboundEmail.findFirst({ where: { companyId: ctx.companyId, template: "test" }, orderBy: { createdAt: "desc" }, select: { error: true } });
    throw new ValidationError(`The test email could not be sent: ${row?.error ?? "unknown error"}`);
  }
  return {
    to: ctx.email,
    sendsForReal: setup.sendsForReal,
  };
}

/** Stop sending from the connected Gmail account (D-087). */
export async function disconnectGmailAccount(ctx: StaffContext, ip?: string) {
  authorize(ctx, "settings.manage");
  const address = await disconnectGmail(ctx.companyId);
  if (!address) throw new NotFoundError();
  await audit({ action: "email.gmail_disconnect", actorId: ctx.userId, companyId: ctx.companyId, meta: { address }, ip });
}

/** A held email's text is kept only until a send is tried, so don't try one that can't work. */
async function requireSending() {
  if (!(await canSendNow())) throw new ValidationError("Gmail isn't connected, so nothing was sent. Connect it above, then try again.");
}

export const heldEditInput = z
  .object({
    subject: z.string().trim().min(1, "Enter a subject.").max(200, "Keep the subject under 200 characters."),
    text: z.string().trim().min(1, "The message can't be empty.").max(20_000, "The message is too long."),
    edited: z.boolean().default(false),
  })
  .strict();

/** Send one held or failed email (as it is, or edited). */
export async function sendHeld(ctx: StaffContext, id: string, input: z.input<typeof heldEditInput>, ip?: string) {
  authorize(ctx, "settings.manage");
  const d = heldEditInput.parse(input);
  await requireSending();
  const ok = await sendHeldMail(id, ctx.companyId, ctx.userId, d.edited ? { subject: d.subject, text: d.text } : undefined);
  if (ok === null) throw new NotFoundError();
  await audit({ action: "email.outbox_send", actorId: ctx.userId, companyId: ctx.companyId, targetType: "OutboundEmail", targetId: id, meta: { edited: d.edited, ok }, ip });
  if (!ok) throw new ValidationError("The email could not be sent. It's under “Didn't go out” with the reason, and you can try again.");
}

/** Send everything waiting, as it is. */
export async function sendAllHeld(ctx: StaffContext, ip?: string) {
  authorize(ctx, "settings.manage");
  await requireSending();
  const rows = await db.outboundEmail.findMany({ where: { companyId: ctx.companyId, status: "held" }, select: { id: true }, orderBy: { createdAt: "asc" }, take: 200 });
  let sent = 0;
  let failed = 0;
  for (const r of rows) {
    const ok = await sendHeldMail(r.id, ctx.companyId, ctx.userId);
    if (ok) sent++;
    else if (ok === false) failed++;
  }
  await audit({ action: "email.outbox_send_all", actorId: ctx.userId, companyId: ctx.companyId, meta: { sent, failed }, ip });
  return { sent, failed };
}

export async function discardHeld(ctx: StaffContext, id: string, ip?: string) {
  authorize(ctx, "settings.manage");
  if (!(await discardHeldMail(id, ctx.companyId, ctx.userId))) throw new NotFoundError();
  await audit({ action: "email.outbox_discard", actorId: ctx.userId, companyId: ctx.companyId, targetType: "OutboundEmail", targetId: id, ip });
}
