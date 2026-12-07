import type { Metadata } from "next";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/session";
import { Heading } from "@/components/shared/heading";
import { ProfileForm } from "./form";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const ctx = await requireStaff();
  const user = await db.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { name: true, email: true, phone: true } });
  return (
    <div className="space-y-6">
      <Heading variant="small" title="Profile information" description="Update your name and phone number" />
      <ProfileForm name={user.name} email={user.email} phone={user.phone ?? ""} />
    </div>
  );
}
