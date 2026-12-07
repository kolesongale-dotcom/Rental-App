import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getStaffContext } from "@/lib/auth/session";
import { AuthLayout } from "../auth-layout";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Log in" };

const STATUS: Record<string, string> = {
  reset: "Your password has been reset. Log in with your new password.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (await getStaffContext()) redirect("/");
  const sp = await searchParams;
  return (
    <AuthLayout title="Log in to your account" description="Enter your email and password below to log in">
      <LoginForm next={sp.next ?? ""} status={sp.status ? STATUS[sp.status] : undefined} />
    </AuthLayout>
  );
}
