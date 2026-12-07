import "server-only";
import { db } from "@/lib/db";
import { authorize } from "@/lib/permissions/authorize";
import type { StaffContext } from "@/lib/permissions/context";
import { paginate, tableParams } from "../table";

const params = tableParams(["created_at"] as const, "created_at");

export async function listAuditLog(ctx: StaffContext, raw: Record<string, string>) {
  authorize(ctx, "audit.view");
  const p = params.parse({ sort: "-created_at", ...raw });
  const where = {
    companyId: ctx.companyId,
    ...(p.search ? { action: { contains: p.search, mode: "insensitive" as const } } : {}),
  };
  const [total, rows] = await Promise.all([
    db.auditLog.count({ where }),
    db.auditLog.findMany({
      where,
      orderBy: { createdAt: p.sort.desc ? "desc" : "asc" },
      skip: (p.page - 1) * p.per_page,
      take: p.per_page,
      include: { actor: { select: { name: true, email: true } } },
    }),
  ]);
  const data = rows.map((r) => ({
    id: r.id,
    createdAt: r.createdAt.toISOString(),
    action: r.action,
    actor: r.actor?.name ?? "System",
    target: r.targetType ? `${r.targetType}` : "",
    ip: r.ip ?? "",
  }));
  return { ...paginate(data, total, p.page, p.per_page), params: p };
}
