"use client";

import { useState } from "react";
import { Mail, ShieldOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { formatDateTime } from "@/components/shared/format";
import { useSubmit } from "@/components/lt/form";
import type { PortalAccess } from "@/server/portal/auth";
import { disableTenantPortalAction, inviteTenantPortalAction } from "../../actions";

const STATUS_TEXT = { none: "Not invited", invited: "Invite sent, not set up yet", active: "Using the portal", disabled: "Access turned off" } as const;

/** Staff side of the tenant portal: send an invite, re-send it, or turn access off (OpenKOS tenant invite). */
export function PortalAccessPanel({ tenantId, access, canInvite }: { tenantId: string; access: PortalAccess; canInvite: boolean }) {
  const [confirm, setConfirm] = useState<"invite" | "disable" | null>(null);
  const { submit, pending } = useSubmit(() => setConfirm(null));
  const inviteLabel = access.status === "none" ? "Send Portal Invite" : access.status === "invited" ? "Resend Invite" : "Invite Again";
  return (
    <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
      <h2 className="border-b px-4 py-3 text-sm font-semibold">Tenant portal</h2>
      <div className="space-y-3 px-4 py-3 text-sm">
        <p>
          {access.inviteFailed ? <span className="font-medium text-destructive">Invite not sent: the email didn&apos;t go out</span> : <span className="font-medium">{STATUS_TEXT[access.status]}</span>}
          {access.status === "active" && access.lastLoginAt && <span className="block text-muted-foreground">Last signed in {formatDateTime(access.lastLoginAt)}</span>}
          {access.status === "invited" && access.invitedAt && <span className="block text-muted-foreground">{access.inviteFailed ? "Tried" : "Invited"} {formatDateTime(access.invitedAt)}</span>}
        </p>
        <p className="text-muted-foreground">
          In the portal they can see their lease and invoices, tell you about payments, request repairs and download documents you share.
        </p>
        {canInvite && (
          <div className="flex flex-wrap gap-2">
            {access.status !== "active" && (
              <Button variant="outline" onClick={() => setConfirm("invite")} disabled={!access.email}>
                <Mail className="size-4" /> {inviteLabel}
              </Button>
            )}
            {(access.status === "active" || access.status === "invited") && (
              <Button variant="ghost" onClick={() => setConfirm("disable")}>
                <ShieldOff className="size-4" /> Turn Off Access
              </Button>
            )}
          </div>
        )}
        {canInvite && !access.email && <p className="text-xs text-muted-foreground">Add an email address to this tenant to invite them.</p>}
      </div>
      {confirm === "invite" && (
        <ConfirmDialog
          open
          onOpenChange={(o) => !o && setConfirm(null)}
          title="Send portal invite"
          description={`We'll email ${access.email} a link to set a password. It works for 7 days.`}
          confirmLabel="Send Invite"
          pending={pending}
          onConfirm={() => submit(() => inviteTenantPortalAction(tenantId))}
        />
      )}
      {confirm === "disable" && (
        <ConfirmDialog
          open
          onOpenChange={(o) => !o && setConfirm(null)}
          title="Turn off portal access"
          description="They're signed out everywhere and can't sign in again until you send a new invite."
          confirmLabel="Turn Off"
          destructive
          pending={pending}
          onConfirm={() => submit(() => disableTenantPortalAction(tenantId))}
        />
      )}
    </section>
  );
}
