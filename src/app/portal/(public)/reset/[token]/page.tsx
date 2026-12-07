import type { Metadata } from "next";
import { AuthLayout } from "@/app/(auth)/auth-layout";
import { TextLink } from "@/components/shared/text-link";
import { portalTokenInfo } from "@/server/portal/auth";
import { PortalPasswordForm } from "../../forms";

export const metadata: Metadata = { title: "Choose a new password", referrer: "no-referrer" };

export default async function ResetPasswordPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const info = token.length <= 100 ? await portalTokenInfo(token, "reset") : null;
  if (!info)
    return (
      <AuthLayout title="Link expired" description="This link is invalid, already used or expired.">
        <p className="text-center text-sm text-muted-foreground">
          Request a new link from <TextLink href="/portal/forgot">Forgot password</TextLink>.
        </p>
        <p className="text-center text-sm">
          <TextLink href="/portal/login">Go to sign in</TextLink>
        </p>
      </AuthLayout>
    );
  return (
    <AuthLayout title="Choose a new password" description={`Hi ${info.firstName}, choose a new password.`}>
      <PortalPasswordForm kind="reset" token={token} email={info.email} />
    </AuthLayout>
  );
}
