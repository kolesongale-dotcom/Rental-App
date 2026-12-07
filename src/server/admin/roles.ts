import "server-only";
import { z } from "zod";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { authorize } from "@/lib/permissions/authorize";
import { ForbiddenError, NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { isPermission, SYSTEM_ROLES } from "@/lib/permissions/catalog";
import { paginate, tableParams } from "../table";
import type { Prisma } from "@/generated/prisma/client";

const SYSTEM_KEYS = new Set<string>(SYSTEM_ROLES.map((r) => r.key));
export const ROLE_COLORS = [
  "#2563eb", "#059669", "#d97706", "#e11d48", "#7c3aed",
  "#475569", "#0891b2", "#be185d", "#65a30d", "#ea580c",
] as const;

export const roleListParams = tableParams(["label", "users_count"] as const, "label");
const roleStatus = z.enum(["active", "disabled"]).optional().catch(undefined);

export type RoleRow = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  color: string | null;
  isSystem: boolean;
  isActive: boolean;
  usersCount: number;
  permissionsCount: number;
};

export async function listRoles(ctx: StaffContext, raw: Record<string, string>) {
  authorize(ctx, "roles.manage");
  const params = roleListParams.parse(raw);
  const status = roleStatus.parse(raw.status || undefined);
  const where: Prisma.RoleWhereInput = {
    companyId: ctx.companyId,
    ...(params.search
      ? {
          OR: [
            { name: { contains: params.search, mode: "insensitive" } },
            { key: { contains: params.search, mode: "insensitive" } },
            { description: { contains: params.search, mode: "insensitive" } },
          ],
        }
      : {}),
    ...(status ? { isActive: status === "active" } : {}),
  };
  const dir = params.sort.desc ? "desc" : "asc";
  const orderBy: Prisma.RoleOrderByWithRelationInput =
    params.sort.col === "users_count" ? { memberships: { _count: dir } } : { name: dir };
  const [total, rows] = await Promise.all([
    db.role.count({ where }),
    db.role.findMany({
      where,
      orderBy: [orderBy, { name: "asc" }],
      skip: (params.page - 1) * params.per_page,
      take: params.per_page,
      include: { _count: { select: { memberships: true, permissions: true } } },
    }),
  ]);
  const data: RoleRow[] = rows.map((r) => ({
    id: r.id,
    key: r.key,
    name: r.name,
    description: r.description,
    color: r.color,
    isSystem: r.isSystem,
    isActive: r.isActive,
    usersCount: r._count.memberships,
    permissionsCount: r._count.permissions,
  }));
  return { ...paginate(data, total, params.page, params.per_page), params: { ...params, status: status ?? "" } };
}

export async function getRole(ctx: StaffContext, id: string) {
  authorize(ctx, "roles.manage");
  const role = await db.role.findFirst({
    where: { id, companyId: ctx.companyId },
    include: {
      permissions: true,
      memberships: { include: { user: { select: { id: true, name: true, email: true, status: true } } } },
    },
  });
  if (!role) throw new NotFoundError();
  return {
    id: role.id,
    key: role.key,
    name: role.name,
    description: role.description,
    color: role.color,
    isSystem: role.isSystem,
    isActive: role.isActive,
    permissions: role.permissions.map((p) => p.permission).sort(),
    users: role.memberships.map((m) => m.user),
  };
}

/** Roles offered in the user form. Only roles the actor is allowed to hand out. */
export async function roleOptions(ctx: StaffContext) {
  const roles = await db.role.findMany({
    where: { companyId: ctx.companyId, isActive: true },
    orderBy: [{ isSystem: "desc" }, { name: "asc" }],
    include: { permissions: true },
  });
  return roles
    .filter((r) => canAssignRole(ctx, r.key, r.permissions.map((p) => p.permission)))
    .map((r) => ({
      id: r.id,
      key: r.key,
      name: r.name,
      allProperties: r.permissions.some((p) => p.permission === "properties.all"),
    }));
}

/** No privilege escalation: only an owner hands out Owner; nobody grants more than they hold. */
export function canAssignRole(ctx: Pick<StaffContext, "role" | "permissions">, roleKey: string, permissions: string[]) {
  if (roleKey === "owner") return ctx.role.key === "owner";
  return permissions.every((p) => ctx.permissions.has(p));
}

const slug = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, "Use at least 2 characters.")
  .max(40, "Use at most 40 characters.")
  .regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/, "Use lowercase letters, numbers and dashes.");

export const roleInput = z.object({
  key: slug,
  name: z.string().trim().min(2, "Use at least 2 characters.").max(60),
  description: z.string().trim().max(200).optional().default(""),
  color: z.enum(ROLE_COLORS).catch(ROLE_COLORS[0]),
  isActive: z.boolean().default(true),
  permissions: z.array(z.string()).max(200),
});
export type RoleInput = z.input<typeof roleInput>;

function checkPermissions(ctx: StaffContext, permissions: string[]) {
  const unknown = permissions.filter((p) => !isPermission(p));
  if (unknown.length) throw new RoleError({ permissions: "Unknown permission." });
  if (!permissions.every((p) => ctx.permissions.has(p))) {
    throw new RoleError({ permissions: "You can only grant permissions you have yourself." });
  }
}

export class RoleError extends Error {
  constructor(readonly fields: Record<string, string>) {
    super(Object.values(fields)[0]);
  }
}

export async function createRole(ctx: StaffContext, input: RoleInput, ip?: string) {
  authorize(ctx, "roles.manage");
  const data = roleInput.parse(input);
  if (SYSTEM_KEYS.has(data.key)) throw new RoleError({ key: "This identifier is reserved." });
  const permissions = [...new Set(data.permissions)];
  checkPermissions(ctx, permissions);
  const exists = await db.role.findUnique({ where: { companyId_key: { companyId: ctx.companyId, key: data.key } } });
  if (exists) throw new RoleError({ key: "A role with this identifier already exists." });
  const role = await db.role.create({
    data: {
      companyId: ctx.companyId,
      key: data.key,
      name: data.name,
      description: data.description || null,
      color: data.color,
      isActive: true,
      permissions: { create: permissions.map((permission) => ({ permission })) },
    },
  });
  await audit({
    action: "roles.create",
    actorId: ctx.userId,
    companyId: ctx.companyId,
    targetType: "role",
    targetId: role.id,
    meta: { key: role.key, permissions },
    ip,
  });
  return role;
}

export async function updateRole(ctx: StaffContext, id: string, input: Omit<RoleInput, "key">, ip?: string) {
  authorize(ctx, "roles.manage");
  const role = await db.role.findFirst({ where: { id, companyId: ctx.companyId }, include: { permissions: true } });
  if (!role) throw new NotFoundError();
  if (role.isSystem) throw new ForbiddenError("System roles cannot be changed. Clone one to customize it.");
  const data = roleInput.parse({ ...input, key: role.key });
  const permissions = [...new Set(data.permissions)];
  checkPermissions(ctx, permissions);
  // Also block removing permissions the actor lacks (they could not add them back).
  const removed = role.permissions.map((p) => p.permission).filter((p) => !permissions.includes(p));
  if (!removed.every((p) => ctx.permissions.has(p))) {
    throw new RoleError({ permissions: "You can only change permissions you have yourself." });
  }
  await db.$transaction([
    db.rolePermission.deleteMany({ where: { roleId: id } }),
    db.role.update({
      where: { id },
      data: {
        name: data.name,
        description: data.description || null,
        color: data.color,
        isActive: data.isActive,
        permissions: { create: permissions.map((permission) => ({ permission })) },
      },
    }),
  ]);
  await audit({
    action: "roles.update",
    actorId: ctx.userId,
    companyId: ctx.companyId,
    targetType: "role",
    targetId: id,
    meta: { permissions, isActive: data.isActive },
    ip,
  });
}

export async function cloneRole(ctx: StaffContext, id: string, key: string, ip?: string) {
  authorize(ctx, "roles.manage");
  const source = await db.role.findFirst({ where: { id, companyId: ctx.companyId }, include: { permissions: true } });
  if (!source) throw new NotFoundError();
  const parsedKey = slug.safeParse(key);
  if (!parsedKey.success) throw new RoleError({ key: parsedKey.error.issues[0].message });
  return createRole(
    ctx,
    {
      key: parsedKey.data,
      name: `${source.name} (copy)`,
      description: source.description ?? "",
      color: (ROLE_COLORS as readonly string[]).includes(source.color ?? "") ? (source.color as (typeof ROLE_COLORS)[number]) : ROLE_COLORS[0],
      permissions: source.permissions.map((p) => p.permission),
    },
    ip,
  );
}

export async function deleteRole(ctx: StaffContext, id: string, ip?: string) {
  authorize(ctx, "roles.manage");
  const role = await db.role.findFirst({
    where: { id, companyId: ctx.companyId },
    include: { _count: { select: { memberships: true } } },
  });
  if (!role) throw new NotFoundError();
  if (role.isSystem) throw new ForbiddenError("System roles cannot be deleted.");
  if (role._count.memberships > 0) {
    throw new RoleError({
      form: `Move this role's ${role._count.memberships} user${role._count.memberships === 1 ? "" : "s"} to another role first.`,
    });
  }
  await db.role.delete({ where: { id } });
  await audit({
    action: "roles.delete",
    actorId: ctx.userId,
    companyId: ctx.companyId,
    targetType: "role",
    targetId: id,
    meta: { key: role.key },
    ip,
  });
}
