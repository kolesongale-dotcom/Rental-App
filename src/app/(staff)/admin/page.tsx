import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth/session";
import { NAV } from "@/components/shell/nav-config";

/** /admin opens the first Admin page the user may see. */
export default async function AdminHome() {
  const ctx = await requireStaff();
  const first = NAV.admin.sections.flatMap((s) => s.items).find((i) => !i.permission || ctx.permissions.has(i.permission));
  redirect(first?.href ?? "/");
}
