import type { Metadata } from "next";
import { AuthLayout } from "@/app/(auth)/auth-layout";
import { PortalForgotForm } from "../forms";

export const metadata: Metadata = { title: "Forgot password" };

export default function PortalForgotPage() {
  return (
    <AuthLayout title="Forgot password" description="Enter the email your landlord has for you and we'll send a link">
      <PortalForgotForm />
    </AuthLayout>
  );
}
