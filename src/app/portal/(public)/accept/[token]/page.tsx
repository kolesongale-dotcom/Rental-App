import type { Metadata } from "next";
import { AuthLayout } from "@/app/(auth)/auth-layout";
import { TextLink } from "@/components/shared/text-link";
import { portalTokenInfo } from "@/server/portal/auth";
import { PortalPasswordForm } from "../../forms";

export const metadata: Metadata = { title: "Set up your account", referrer: "no-referrer" };

export default async function AcceptInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const info = token.length <= 100 ? await portalTokenInfo(token, "invite") : null;
  if (!info)
    return (
      <AuthLayout title="Link expired" description="This link is invalid, already used or expired.">
        <p className="text-center text-sm text-muted-foreground">Ask your landlord to send a new invite.</p>
        <p className="text-center text-sm">
          <TextLink href="/portal/login">Go to sign in</TextLink>
        </p>
      </AuthLayout>
    );
  return (
    <AuthLayout title="Set up your account" description={`Hi ${info.firstName}, choose a password for your ${info.companyName} tenant portal.`}>
      <PortalPasswordForm kind="invite" token={token} email={info.email} />
    </AuthLayout>
  );
}
