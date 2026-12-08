import type { Metadata } from "next";
import { History, Inbox, Mail } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { emailOverview } from "@/server/email-admin";
import { formatDateTime } from "@/components/shared/format";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { Callout, DescriptionList, EmptyRow, PageBody, PageHeader, Section, StatusBadge } from "@/components/st/ui";
import { HeldList, SendAllButton, SetupHelpButton, TestEmailButton } from "./email-client";

export const metadata: Metadata = { title: "Email" };

const DRIVER = { log: "Not set up: emails are written to the server log", smtp: "SMTP", resend: "Resend", memory: "Test mode" } as const;
const TONE = { sent: "success", failed: "danger", discarded: "neutral", queued: "info", held: "warning" } as const;

// D-077: mail setup status, test send, the Outbox and recent emails.
export default async function EmailAdminPage() {
  const ctx = await requireStaff();
  if (!can(ctx, "settings.manage")) return <NoAccess />;
  const o = await emailOverview(ctx);
  const s = o.setup;
  return (
    <>
      <ModuleHeader crumbs={[{ title: "Email", href: "/admin/email" }]} />
      <PageHeader title="Email" description="How the app sends email, and emails waiting for your review." actions={<SetupHelpButton />} />
      <PageBody>
        <Section title="Sending" icon={Mail} action={<TestEmailButton />}>
          <div className="space-y-4">
            {!s.sendsForReal && (
              <Callout tone="warning" title="Email isn't set up yet">
                Nothing reaches tenants, guests or staff until it is. Open &ldquo;How to set up email&rdquo; above.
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
          </div>
        </Section>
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
                  <StatusBadge status={r.status} tone={TONE[r.status]} />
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
