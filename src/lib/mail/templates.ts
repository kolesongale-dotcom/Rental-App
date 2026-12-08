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

export type RentReminderKind = "upcoming" | "due_today" | "overdue";

/** Rent reminder to a tenant (replaces OpenKOS's WhatsApp reminders; brief §25). */
export function rentReminderEmail(opts: {
  to: string;
  firstName: string;
  companyName: string;
  companyPhone?: string | null;
  companyEmail?: string | null;
  kind: RentReminderKind;
  invoiceNumber: string;
  place: string;
  period: string | null;
  balance: string;
  dueDate: string;
  payUrl: string | null;
}): MailMessage {
  const subject = {
    upcoming: `Rent reminder: ${opts.balance} due ${opts.dueDate}`,
    due_today: `Rent is due today: ${opts.balance}`,
    overdue: `Past due: ${opts.balance} was due ${opts.dueDate}`,
  }[opts.kind];
  const lead = {
    upcoming: `This is a friendly reminder that ${opts.balance} is due on ${opts.dueDate}.`,
    due_today: `${opts.balance} is due today, ${opts.dueDate}.`,
    overdue: `Our records show ${opts.balance} is past due. It was due on ${opts.dueDate}.`,
  }[opts.kind];
  const details = [
    `Invoice: ${opts.invoiceNumber}`,
    `Home: ${opts.place}`,
    ...(opts.period ? [`Period: ${opts.period}`] : []),
    `Amount due: ${opts.balance}`,
  ];
  const contact = [opts.companyPhone, opts.companyEmail].filter(Boolean).join(" · ");
  const how = opts.payUrl ? "You can pay online with the link below." : "Please contact us if you have questions about how to pay.";
  const closing = "If you've already paid, thank you, and please ignore this message.";
  const sign = contact ? `${opts.companyName} · ${contact}` : opts.companyName;
  const text = [`Hi ${opts.firstName},`, lead, details.join("\n"), how, ...(opts.payUrl ? [opts.payUrl] : []), closing, sign].join("\n\n") + "\n";
  const detailHtml = `<table role="presentation" style="margin:4px 0 16px;font-size:14px;color:#3f3f46">${details
    .map((d) => {
      const [k, ...v] = d.split(": ");
      return `<tr><td style="padding:2px 16px 2px 0;color:#71717a">${esc(k)}</td><td style="padding:2px 0;font-weight:500">${esc(v.join(": "))}</td></tr>`;
    })
    .join("")}</table>`;
  return {
    template: `rent_reminder_${opts.kind}`,
    to: opts.to,
    subject,
    text,
    html: layout(
      subject,
      p(`Hi ${opts.firstName},`) + p(lead) + detailHtml + p(how) + (opts.payUrl ? button(opts.payUrl, "Pay now") : "") + p(closing) + p(sign),
    ),
  };
}

/** Automatic late-fee notice (D-073), to everyone on the lease. Sent once per invoice. */
export function lateFeeNoticeEmail(opts: {
  to: string;
  firstName: string;
  companyName: string;
  companyPhone?: string | null;
  companyEmail?: string | null;
  invoiceNumber: string;
  place: string;
  dueDate: string;
  fee: string;
  balance: string;
  payUrl: string | null;
}): MailMessage {
  const subject = `Late fee added: ${opts.fee} on invoice ${opts.invoiceNumber}`;
  const lead = `Rent for ${opts.place} was due on ${opts.dueDate} and we haven't received it yet. A late fee of ${opts.fee} has been added under your lease.`;
  const details = [`Invoice: ${opts.invoiceNumber}`, `Late fee: ${opts.fee}`, `Amount now due: ${opts.balance}`];
  const contact = [opts.companyPhone, opts.companyEmail].filter(Boolean).join(" · ");
  const how = opts.payUrl ? "You can pay online with the link below." : "Please contact us if you have questions about how to pay.";
  const closing = "This notice was sent automatically. If you've already paid or made arrangements with us, please get in touch.";
  const sign = contact ? `${opts.companyName} · ${contact}` : opts.companyName;
  const text = [`Hi ${opts.firstName},`, lead, details.join("\n"), how, ...(opts.payUrl ? [opts.payUrl] : []), closing, sign].join("\n\n") + "\n";
  const detailHtml = `<table role="presentation" style="margin:4px 0 16px;font-size:14px;color:#3f3f46">${details
    .map((d) => {
      const [k, ...v] = d.split(": ");
      return `<tr><td style="padding:2px 16px 2px 0;color:#71717a">${esc(k)}</td><td style="padding:2px 0;font-weight:500">${esc(v.join(": "))}</td></tr>`;
    })
    .join("")}</table>`;
  return {
    template: "late_fee_notice",
    to: opts.to,
    subject,
    text,
    html: layout(subject, p(`Hi ${opts.firstName},`) + p(lead) + detailHtml + p(how) + (opts.payUrl ? button(opts.payUrl, "Pay now") : "") + p(closing) + p(sign)),
  };
}

/** Tenant portal invite (sent from the tenant's page by staff). */
export function tenantInviteEmail(opts: { to: string; name: string; companyName: string; url: string; days: number }): MailMessage {
  const subject = `Your tenant portal with ${opts.companyName}`;
  const lines = [
    `Hi ${opts.name},`,
    `${opts.companyName} set up an online portal for you. You can see your lease and rent invoices, tell us about a payment you made, request repairs and download your documents.`,
    `Choose a password to get started. This link works for ${opts.days} days.`,
  ];
  return {
    template: "tenant_portal_invite",
    to: opts.to,
    subject,
    text: `${lines.join("\n\n")}\n\n${opts.url}\n`,
    html: layout(subject, lines.map(p).join("") + button(opts.url, "Set up my account") + p("If you weren't expecting this, you can ignore this email.")),
  };
}

/**
 * Guest emails for short-term stays (D-022): one shape for every message. Details are
 * shown as a label/value table; the button opens the private trip page.
 */
export function stayEmail(opts: {
  template: string;
  to: string;
  subject: string;
  firstName: string;
  lines: string[];
  details?: [string, string][];
  payUrl?: string | null;
  tripUrl?: string | null;
  sign: string;
}): MailMessage {
  const details = opts.details ?? [];
  const detailHtml = details.length
    ? `<table role="presentation" style="margin:4px 0 16px;font-size:14px;color:#3f3f46">${details
        .map(([k, v]) => `<tr><td style="padding:2px 16px 2px 0;color:#71717a">${esc(k)}</td><td style="padding:2px 0;font-weight:500">${esc(v)}</td></tr>`)
        .join("")}</table>`
    : "";
  const text =
    [`Hi ${opts.firstName},`, ...opts.lines, details.map(([k, v]) => `${k}: ${v}`).join("\n"), ...(opts.payUrl ? [`Pay: ${opts.payUrl}`] : []), ...(opts.tripUrl ? [`Your trip: ${opts.tripUrl}`] : []), opts.sign]
      .filter(Boolean)
      .join("\n\n") + "\n";
  return {
    template: opts.template,
    to: opts.to,
    subject: opts.subject,
    text,
    html: layout(
      opts.subject,
      p(`Hi ${opts.firstName},`) +
        opts.lines.map(p).join("") +
        detailHtml +
        (opts.payUrl ? button(opts.payUrl, "Pay now") : "") +
        (opts.tripUrl ? button(opts.tripUrl, "View your trip") : "") +
        p(opts.sign),
    ),
  };
}

/** A short note to staff about something new (D-076), with a link to it in the app. */
export function staffNoticeEmail(opts: { to: string; name: string; template: string; subject: string; lines: string[]; url: string; action: string }): MailMessage {
  const footer = "You get this because of your notification settings (My Account → Notifications).";
  return {
    template: opts.template,
    to: opts.to,
    subject: opts.subject,
    text: [`Hi ${opts.name},`, ...opts.lines, opts.url, footer].join("\n\n") + "\n",
    html: layout(opts.subject, p(`Hi ${opts.name},`) + opts.lines.map(p).join("") + button(opts.url, opts.action) + p(footer)),
  };
}

/** A notice to a tenant (D-084): payment reviewed, repair update, late fee, lease ending. Links to the portal. */
export function tenantNoticeEmail(opts: { to: string; firstName: string; template: string; subject: string; lines: string[]; url: string; action: string; sign: string }): MailMessage {
  return {
    template: opts.template,
    to: opts.to,
    subject: opts.subject,
    text: [`Hi ${opts.firstName},`, ...opts.lines, `${opts.action}: ${opts.url}`, opts.sign].join("\n\n") + "\n",
    html: layout(opts.subject, p(`Hi ${opts.firstName},`) + opts.lines.map(p).join("") + button(opts.url, opts.action) + p(opts.sign)),
  };
}
