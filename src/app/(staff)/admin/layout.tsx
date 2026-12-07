import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { requireStaff } from "@/lib/auth/session";
import { canUseModule } from "@/lib/permissions/authorize";
import { ModuleShell } from "@/components/shell/module-shell";
import { NoAccess } from "@/components/shell/no-access";
import { canOpenModule } from "@/components/shell/nav-config";

export default async function ModuleLayout({ children }: { children: ReactNode }) {
  const ctx = await requireStaff();
  if (!canOpenModule(ctx.permissions, "admin", canUseModule(ctx, "admin"))) return <NoAccess message="Your role doesn't include this area." />;
  const open = (await cookies()).get("sidebar_state")?.value !== "false";
  return (
    <ModuleShell module="admin" permissions={[...ctx.permissions]} defaultOpen={open}>
      {children}
    </ModuleShell>
  );
}
