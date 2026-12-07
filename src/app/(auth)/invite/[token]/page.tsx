import type { Metadata } from "next";
import { findValidInvitation } from "@/server/auth";
import { AuthLayout } from "../../auth-layout";
import { AcceptInvitationForm } from "./form";

export const metadata: Metadata = { title: "Accept invitation", referrer: "no-referrer" };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invitation = await findValidInvitation(token);
  if (!invitation) {
    return (
      <AuthLayout title="Invitation expired" description="This invitation is invalid, already used, or has expired">
        <p className="text-center text-sm text-muted-foreground">Ask the person who invited you to send a new link.</p>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout title="Accept invitation" description={`Set your password to join ${invitation.company.name}`}>
      <AcceptInvitationForm token={token} email={invitation.email} name={invitation.user.name} />
    </AuthLayout>
  );
}
