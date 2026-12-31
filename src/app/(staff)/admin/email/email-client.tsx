"use client";

import { useState } from "react";
import { CircleHelp, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { formatDateTime } from "@/components/shared/format";
import { useSubmit } from "@/components/lt/form";
import { FormDialog } from "@/components/st/dialogs";
import { StField, TextArea, TextInput } from "@/components/st/form";
import { EmptyRow } from "@/components/st/ui";
import { Spinner } from "@/components/ui/spinner";
import type { EmailOverview } from "@/server/email-admin";
import { disconnectGmailAction, discardHeldAction, sendAllHeldAction, sendHeldAction, sendTestEmailAction } from "../email-actions";

export function TestEmailButton() {
  const { submit, pending } = useSubmit();
  return (
    <Button size="sm" variant="outline" disabled={pending} onClick={() => submit(() => sendTestEmailAction())}>
      {pending ? <Spinner /> : <Send aria-hidden />} Send Test Email
    </Button>
  );
}

export function DisconnectGmailButton({ address }: { address: string }) {
  const [open, setOpen] = useState(false);
  const { submit, pending } = useSubmit(() => setOpen(false));
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        Disconnect
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Disconnect Gmail?"
        description={`The app stops sending from ${address}. Until you connect an account again, nobody gets email, including password resets.`}
        confirmLabel="Disconnect"
        destructive
        pending={pending}
        onConfirm={() => submit(() => disconnectGmailAction())}
      />
    </>
  );
}

const code = "rounded bg-muted px-1 py-0.5 font-mono text-xs";

/** Setup help lives in a pop-up, not on the page. */
export function SetupHelpButton({ redirectUri }: { redirectUri: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        <CircleHelp aria-hidden /> How to set up email
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>How to set up email</DialogTitle>
            <DialogDescription>Email settings live in the server&apos;s environment, not in the app, so passwords are never stored in the database. A connected Gmail account is the one exception: its Google access is stored encrypted.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 text-sm leading-6">
            <section>
              <h3 className="font-medium">Where the settings go</h3>
              <p className="text-muted-foreground">
                On your own computer: the <code className={code}>.env</code> file. On Railway: the service&apos;s <span className="font-medium text-foreground">Variables</span> tab. Restart the app after changing them, then use Send Test Email.
              </p>
            </section>
            <section>
              <h3 className="font-medium">Option 1: Gmail (no domain needed)</h3>
              <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
                <li>Create a Gmail account for the rentals. Do the next steps signed in to Google as that account only.</li>
                <li>
                  Open <span className="break-all">console.cloud.google.com/auth/overview/personal</span>. This &ldquo;Personal&rdquo; setup lets only that one account be used.
                </li>
                <li>
                  Create a new project, choose Web application, and add this authorized redirect URI: <code className={`${code} break-all`}>{redirectUri}</code>
                </li>
                <li>Copy the client ID and client secret. Google shows the secret only once.</li>
                <li>In the same project, search for &ldquo;Gmail API&rdquo; and enable it.</li>
                <li>
                  Set <code className={code}>MAIL_DRIVER=gmail</code>, <code className={code}>GOOGLE_CLIENT_ID</code> and <code className={code}>GOOGLE_CLIENT_SECRET</code>.
                </li>
                <li>Come back here and press Connect Gmail, then Send Test Email.</li>
              </ol>
              <p className="mt-1 text-muted-foreground">A free Gmail account can send to about 500 people a day. Changing its password ends the connection: come back here and connect again.</p>
            </section>
            <section>
              <h3 className="font-medium">Option 2: Resend (your own domain)</h3>
              <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
                <li>Create a free account at resend.com.</li>
                <li>Add your domain and copy the DNS records it shows into your domain registrar. This lets your email reach inboxes instead of spam.</li>
                <li>Create an API key.</li>
                <li>
                  Set <code className={code}>MAIL_DRIVER=resend</code>, <code className={code}>RESEND_API_KEY</code> and <code className={code}>MAIL_FROM</code>, e.g. <code className={code}>Rentals &lt;rent@yourdomain.com&gt;</code>.
                </li>
              </ol>
              <p className="mt-1 text-muted-foreground">Resend works over the web, so it also works on hosts that block email ports.</p>
            </section>
            <section>
              <h3 className="font-medium">Option 3: An email account you already have (SMTP)</h3>
              <p className="text-muted-foreground">
                Set <code className={code}>MAIL_DRIVER=smtp</code>, <code className={code}>SMTP_HOST</code>, <code className={code}>SMTP_PORT</code> (usually 587), <code className={code}>SMTP_USER</code>, <code className={code}>SMTP_PASSWORD</code>, and <code className={code}>MAIL_FROM</code> with the same address as the account.
              </p>
              <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                <li>Gmail: host smtp.gmail.com; turn on 2-Step Verification and use an app password.</li>
                <li>Outlook.com and Hotmail: host smtp-mail.outlook.com. Microsoft often refuses password sign-in for apps; if the test fails, use Gmail or Resend.</li>
                <li>Railway blocks outgoing email ports on some plans. Use Gmail or Resend there.</li>
              </ul>
            </section>
            <section>
              <h3 className="font-medium">Replies</h3>
              <p className="text-muted-foreground">
                Set <code className={code}>MAIL_REPLY_TO</code> to the inbox where you want replies from tenants and guests, e.g. your personal address.
              </p>
            </section>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

type Held = EmailOverview["failed"][number];

/** A held email, or one that failed (it has an `error`) and can be sent again. */
function HeldRow({ e }: { e: Held }) {
  const failed = e.error !== null;
  const [open, setOpen] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [v, setV] = useState({ subject: e.subject, text: e.text });
  const { submit, pending, errors } = useSubmit(() => { setOpen(false); setDiscard(false); });
  const edited = v.subject !== e.subject || v.text !== e.text;
  return (
    <li className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{e.subject}</p>
        <p className="truncate text-xs text-muted-foreground">
          To {e.to} · {formatDateTime(e.createdAt)}
        </p>
        {failed && <p className="text-xs text-destructive">{e.error}</p>}
      </div>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" onClick={() => { setV({ subject: e.subject, text: e.text }); setOpen(true); }}>
          {failed ? "Send Again" : "Review"}
        </Button>
      </div>
      {open && (
        <FormDialog
          open
          onClose={() => setOpen(false)}
          title={failed ? "Send this email again" : "Review email"}
          description={failed ? `To ${e.to}. It was written on ${formatDateTime(e.createdAt)}, so check the dates and amounts are still right.` : `To ${e.to}. Change anything you like, then send it.`}
          submitLabel={edited ? "Send Edited Email" : "Send"}
          pending={pending}
          formError={errors.form}
          onSubmit={() => submit(() => sendHeldAction(e.id, { ...v, edited }))}
          extra={
            <Button type="button" variant="ghost" className="text-destructive" disabled={pending} onClick={() => { setOpen(false); setDiscard(true); }}>
              <Trash2 aria-hidden /> Discard
            </Button>
          }
        >
          <StField id={`subject-${e.id}`} label="Subject" error={errors.subject}>
            <TextInput id={`subject-${e.id}`} value={v.subject} onChange={(x) => setV({ ...v, subject: x.target.value })} maxLength={200} invalid={!!errors.subject} />
          </StField>
          <StField id={`text-${e.id}`} label="Message" error={errors.text} hint={edited ? "An edited email is sent as plain text, without the button." : undefined}>
            <TextArea id={`text-${e.id}`} rows={12} value={v.text} onChange={(x) => setV({ ...v, text: x.target.value })} invalid={!!errors.text} />
          </StField>
        </FormDialog>
      )}
      <ConfirmDialog
        open={discard}
        onOpenChange={setDiscard}
        title="Discard this email?"
        description={`It won't be sent to ${e.to}. ${failed ? "You can't send it again from here after that." : "The reminder won't be sent again automatically."}`}
        confirmLabel="Discard"
        destructive
        pending={pending}
        onConfirm={() => submit(() => discardHeldAction(e.id))}
      />
    </li>
  );
}

export function HeldList({ held }: { held: Held[] }) {
  if (!held.length) return <EmptyRow>Nothing waiting.</EmptyRow>;
  return (
    <ul className="divide-y">
      {held.map((e) => (
        <HeldRow key={e.id} e={e} />
      ))}
    </ul>
  );
}

export function SendAllButton({ count }: { count: number }) {
  const [open, setOpen] = useState(false);
  const { submit, pending } = useSubmit(() => setOpen(false));
  if (!count) return null;
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Send aria-hidden /> Send All ({count})
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Send all ${count} ${count === 1 ? "email" : "emails"}?`}
        description="They go out as they are. Review one first if you want to change it."
        confirmLabel="Send All"
        pending={pending}
        onConfirm={() => submit(() => sendAllHeldAction())}
      />
    </>
  );
}
