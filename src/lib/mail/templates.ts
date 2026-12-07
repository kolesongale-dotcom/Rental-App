import "server-only";
import type { MailMessage } from "./index";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function layout(title: string, bodyHtml: string) {
  return `<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#18181b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:480px;background:#ffffff;border:1px solid #e4e4e7;border-radius:10px">
<tr><td style="padding:28px">
<p style="margin:0 0 20px;font-size:14px;font-weight:600">Rentals</p>
<h1 style="margin:0 0 12px;font-size:18px">${esc(title)}</h1>
${bodyHtml}
</td></tr></table></td></tr></table></body></html>`;
}

const button = (href: string, label: string) =>
  `<p style="margin:24px 0"><a href="${esc(href)}" style="display:inline-block;background:#18181b;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:14px;font-weight:500">${esc(label)}</a></p>`;

const p = (text: string) => `<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#3f3f46">${esc(text)}</p>`;

export function inviteEmail(opts: { to: string; name: string; inviterName: string; companyName: string; url: string; days: number }): MailMessage {
  const subject = `You're invited to ${opts.companyName}`;
  const lines = [
    `Hi ${opts.name},`,
    `${opts.inviterName} invited you to manage rentals with ${opts.companyName}.`,
    `Set your password to get started. This link works for ${opts.days} days.`,
  ];
  return {
    template: "invite",
    to: opts.to,
    subject,
    text: `${lines.join("\n\n")}\n\n${opts.url}\n`,
    html: layout(subject, lines.map(p).join("") + button(opts.url, "Accept invitation") + p("If you weren't expecting this, you can ignore this email.")),
  };
}

export function resetEmail(opts: { to: string; name: string; url: string; minutes: number }): MailMessage {
  const subject = "Reset your password";
  const lines = [`Hi ${opts.name},`, `Use the link below to choose a new password. It works for ${opts.minutes} minutes and only once.`];
  return {
    template: "password_reset",
    to: opts.to,
    subject,
    text: `${lines.join("\n\n")}\n\n${opts.url}\n\nIf you didn't ask for this, you can ignore this email.\n`,
    html: layout(subject, lines.map(p).join("") + button(opts.url, "Reset password") + p("If you didn't ask for this, you can ignore this email.")),
  };
}
