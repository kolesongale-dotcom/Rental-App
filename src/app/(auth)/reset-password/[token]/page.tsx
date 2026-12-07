import type { Metadata } from "next";
import { findValidReset } from "@/server/auth";
import { TextLink } from "@/components/shared/text-link";
import { AuthLayout } from "../../auth-layout";
import { ResetPasswordForm } from "./form";

export const metadata: Metadata = { title: "Reset password", referrer: "no-referrer" };

export default async function ResetPasswordPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const reset = await findValidReset(token);
  if (!reset) {
    return (
      <AuthLayout title="Link expired" description="This reset link is invalid or has expired">
        <div className="space-x-1 text-center text-sm text-muted-foreground">
          <TextLink href="/forgot-password">Request a new link</TextLink>
        </div>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout title="Reset password" description="Please enter your new password below">
      <ResetPasswordForm token={token} email={reset.user.email} />
    </AuthLayout>
  );
}
