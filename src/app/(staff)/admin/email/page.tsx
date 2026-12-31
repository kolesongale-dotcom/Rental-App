import type { Metadata } from "next";
import { History, Inbox, Mail, MailWarning } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { emailOverview } from "@/server/email-admin";
import { formatDateTime } from "@/components/shared/format";
import { Button } from "@/components/ui/button";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { Callout, DescriptionList, EmptyRow, PageBody, PageHeader, Section, StatusBadge } from "@/components/st/ui";
import { DisconnectGmailButton, HeldList, SendAllButton, SetupHelpButton, TestEmailButton } from "./email-client";

export const metadata: Metadata = { title: "Email" };

const DRIVER = { log: "Not set up: emails are written to the server log", smtp: "SMTP", resend: "Resend", gmail: "Gmail", memory: "Test mode" } as const;
const TONE = { sent: "success", failed: "danger", discarded: "neutral", queued: "info", held: "warning" } as const;

/** What the Connect Gmail round trip ended with (D-087). Fixed messages: nothing from the link is shown. */
const GMAIL_RESULT: Record<string, { tone: "success" | "warning" | "danger"; title: string; body: string }> = {
  connected: { tone: "success", title: "Gmail is connected", body: "Use Send Test Email to check that it arrives." },
  cancelled: { tone: "warning", title: "Gmail wasn't connected", body: "You closed or refused Google's permission page. Connect again when you're ready." },
  permission: { tone: "danger", title: "Permission to send is missing", body: "On Google's page, tick “Send email on your behalf”, then continue." },
  client: { tone: "danger", title: "Google didn't accept the app's ID or secret", body: "Check GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server, then connect again." },
  expired: { tone: "warning", title: "That took too long", body: "The connection attempt ran out or was started in another browser. Connect again." },
  setup: { tone: "danger", title: "Gmail isn't set up on the server yet", body: "Follow “How to set up email” above first." },
  failed: { tone: "danger", title: "Gmail couldn't be connected", body: "Nothing changed. Try again in a minute." },
};

// D-077: mail setup status, test send, the Outbox and recent emails.
export default async function EmailAdminPage({ searchParams }: { searchParams: Promise<{ gmail?: string | string[] }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "settings.manage")) return <NoAccess />;
  const o = await emailOverview(ctx);
  const s = o.setup;
  const g = s.gmail;
  const { gmail: outcome } = await searchParams;
  const said = typeof outcome === "string" && Object.hasOwn(GMAIL_RESULT, outcome) ? GMAIL_RESULT[outcome] : null;
  // A plain link, not next/link: it leaves the app for Google.
  const connect = (label: string, quiet = false) => (
    <Button size="sm" variant={quiet ? "outline" : "default"} asChild>
      <a href="/api/mail/google/connect">{label}</a>
    </Button>
  );
  return (
    <>
      <ModuleHeader crumbs={[{ title: "Email", href: "/admin/email" }]} />
      <PageHeader title="Email" description="How the app sends email, and emails waiting for your review." actions={<SetupHelpButton redirectUri={o.gmailRedirectUri} />} />
      <PageBody>
        <Section title="Sending" icon={Mail} action={<TestEmailButton />}>
          <div className="space-y-4">
            {said && !(outcome === "connected" && !g?.working) && (
              <Callout tone={said.tone} title={said.title}>
                {said.body}
              </Callout>
            )}
            {g?.problem && (
              <Callout tone="danger" title="Gmail stopped working: no email is going out">
                {g.problem}
              </Callout>
            )}
            {!s.sendsForReal && !g?.problem && (
              <Callout tone="warning" title="Email isn't set up yet">
                Nothing reaches tenants, guests or staff until it is. {g?.configured ? "Connect the Gmail account it should send from." : "Open “How to set up email” above."}
              </Callout>
            )}
            {s.missing.length > 0 && (
              <Callout tone="danger" title="Settings missing">
                Add {s.missing.join(", ")} to the server&apos;s environment.
              </Callout>
            )}
            <DescriptionList
              items={[
                { label: "Sends with", value: s.smtpHost ? `SMTP (${s.smtpHost})` : DRIVER[s.driver] },
                { label: "From", value: s.from },
                { label: "Replies go to", value: s.replyTo ?? "The From address" },
                { label: "Test emails go to", value: o.me },
              ]}
            />
            {g?.configured && (
              <div className="flex flex-wrap gap-2">
                {!g.address ? connect("Connect Gmail") : (
                  <>
                    {connect(g.problem ? "Connect Gmail Again" : "Change Gmail Account", !g.problem)}
                    <DisconnectGmailButton address={g.address} />
                  </>
                )}
              </div>
            )}
          </div>
        </Section>
        {o.failed.length > 0 && (
          <Section title="Didn't go out" icon={MailWarning} count={o.failed.length} description="Emails to tenants and guests that couldn't be sent. Kept for 30 days." flush>
            <HeldList held={o.failed} />
          </Section>
        )}
        <Section
          title="Outbox"
          icon={Inbox}
          count={o.held.length}
          description={o.reviewReminders ? "Automatic rent reminders and late-fee notices wait here until you send them." : "Turn on “Review before sending” in Payments → Rent Reminders to hold reminders here first."}
          action={<SendAllButton count={o.held.length} />}
          flush
        >
          <HeldList held={o.held} />
        </Section>
        <Section title="Recent emails" icon={History} flush>
          {o.recent.length ? (
            <ul className="divide-y">
              {o.recent.map((r) => (
                <li key={r.id} className="flex flex-col gap-1 px-4 py-2.5 sm:flex-row sm:items-center sm:gap-4">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">{r.subject}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      To {r.to} · {formatDateTime(r.createdAt)}
                    </p>
                    {r.error && <p className="text-xs text-destructive">{r.error}</p>}
                  </div>
                  {r.status === "sent" && r.driver === "log" ? <StatusBadge label="Not sent: email was off" tone="warning" /> : <StatusBadge status={r.status} tone={TONE[r.status]} />}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyRow>No emails yet.</EmptyRow>
          )}
        </Section>
      </PageBody>
    </>
  );
}
