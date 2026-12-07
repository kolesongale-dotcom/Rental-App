import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTenantContext } from "@/lib/auth/tenant-session";
import { AuthLayout } from "@/app/(auth)/auth-layout";
import { PortalLoginForm } from "../forms";

export const metadata: Metadata = { title: "Tenant sign in" };

export default async function PortalLoginPage() {
  if (await getTenantContext()) redirect("/portal");
  return (
    <AuthLayout title="Tenant Portal" description="Sign in to see your lease, rent and repair requests">
      <PortalLoginForm />
    </AuthLayout>
  );
}
