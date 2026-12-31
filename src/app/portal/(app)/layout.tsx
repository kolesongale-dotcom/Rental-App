import type { ReactNode } from "react";
import { LogOut } from "lucide-react";
import { requireTenant } from "@/lib/auth/tenant-session";
import { Button } from "@/components/ui/button";
import { portalLogoutAction } from "../actions";
import { PortalBottomBar, PortalNav } from "./nav";
import { tenantUnread } from "@/server/inbox";

// Adapted from OpenKOS (Apache-2.0): tenant portal shell. Its own header and nav; nothing from the staff shell.
export default async function PortalLayout({ children }: { children: ReactNode }) {
  const t = await requireTenant();
  const unread = await tenantUnread(t);
  return (
    <div className="flex min-h-dvh flex-col bg-background pb-(--bottombar-h)">
      <header className="border-b bg-card">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{t.companyName}</p>
            <p className="truncate text-xs text-muted-foreground">Tenant portal · {t.name}</p>
          </div>
          <form action={portalLogoutAction}>
            <Button type="submit" variant="ghost" size="sm">
              <LogOut className="size-4" /> Sign out
            </Button>
          </form>
        </div>
        <PortalNav unread={unread} />
      </header>
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4 px-4 py-6">{children}</main>
      <PortalBottomBar unread={unread} />
    </div>
  );
}
