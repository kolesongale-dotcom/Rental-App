import type { Metadata } from "next";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/session";
import { Heading } from "@/components/shared/heading";
import { formatDateTime } from "@/components/shared/format";
import { PasswordForm, SignOutOthers } from "./forms";

export const metadata: Metadata = { title: "Security" };

export default async function SecurityPage() {
  const ctx = await requireStaff();
  const sessions = await db.session.findMany({
    where: { userId: ctx.userId, expiresAt: { gt: new Date() } },
    orderBy: { lastSeenAt: "desc" },
    select: { id: true, userAgent: true, ip: true, lastSeenAt: true },
  });
  return (
    <>
      <div className="space-y-6">
        <Heading variant="small" title="Update password" description="Use a long password that you don't use anywhere else" />
        <PasswordForm />
      </div>
      <div className="space-y-6">
        <Heading variant="small" title="Signed-in devices" description="Where your account is signed in right now" />
        <ul className="divide-y rounded-lg border bg-card text-sm">
          {sessions.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-4 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate font-medium">{s.userAgent ? s.userAgent.slice(0, 80) : "Unknown device"}</p>
                <p className="text-xs text-muted-foreground">
                  {s.ip ?? "—"} · last active {formatDateTime(s.lastSeenAt)}
                </p>
              </div>
              {s.id === ctx.sessionId && <span className="shrink-0 text-xs font-medium text-surface-green-foreground">This device</span>}
            </li>
          ))}
        </ul>
        {sessions.length > 1 && <SignOutOthers />}
      </div>
    </>
  );
}
