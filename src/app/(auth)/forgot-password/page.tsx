import type { Metadata } from "next";
import { AuthLayout } from "../auth-layout";
import { ForgotPasswordForm } from "./form";

export const metadata: Metadata = { title: "Forgot password" };

export default function ForgotPasswordPage() {
  return (
    <AuthLayout title="Forgot password" description="Enter your email to receive a password reset link">
      <ForgotPasswordForm />
    </AuthLayout>
  );
}
