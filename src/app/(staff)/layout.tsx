import type { ReactNode } from "react";
import { requireStaff } from "@/lib/auth/session";
import { canUseModule } from "@/lib/permissions/authorize";
import { switcherProperties } from "@/server/portfolio";
import { selectedPropertyId } from "@/lib/property-filter";
import { TopBar, type ModuleLink } from "@/components/shell/top-bar";
import { StaffBottomBar } from "@/components/shell/staff-bottom-bar";
import { canOpenModule } from "@/components/shell/nav-config";
import { staffUnread } from "@/server/inbox";

export const dynamic = "force-dynamic";

export default async function StaffLayout({ children }: { children: ReactNode }) {
  const ctx = await requireStaff();
  const modules: ModuleLink[] = [];
  if (canOpenModule(ctx.permissions, "lt", canUseModule(ctx, "lt"))) modules.push({ key: "lt", label: "Long-Term", href: "/lt" });
  if (canOpenModule(ctx.permissions, "st", canUseModule(ctx, "st"))) modules.push({ key: "st", label: "Short-Term", href: "/st" });
  if (canOpenModule(ctx.permissions, "admin", canUseModule(ctx, "admin"))) modules.push({ key: "admin", label: "Admin", href: "/admin" });
  const properties = ctx.permissions.has("properties.view") ? await switcherProperties(ctx) : [];
  const selected = await selectedPropertyId(ctx);
  const unread = await staffUnread(ctx);

  return (
    <div className="flex min-h-svh flex-col pb-(--bottombar-h)">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-background px-3 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:ring-2 focus:ring-ring"
      >
        Skip to content
      </a>
      <TopBar
        user={{ name: ctx.name, email: ctx.email }}
        modules={modules}
        properties={properties}
        selectedPropertyId={selected}
        unread={unread}
      />
      <div className="flex flex-1 flex-col">{children}</div>
      <StaffBottomBar modules={modules.map((m) => m.key)} permissions={[...ctx.permissions]} />
    </div>
  );
}
