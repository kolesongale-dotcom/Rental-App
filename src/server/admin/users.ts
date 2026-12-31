import "server-only";
import { z } from "zod";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { audit } from "@/lib/audit";
import { authorize, canProperty } from "@/lib/permissions/authorize";
import { ForbiddenError, NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { hashToken, newToken } from "@/lib/auth/tokens";
import { revokeUserSessions } from "@/lib/auth/session";
import { reallySent, sendMail } from "@/lib/mail";
import { inviteEmail, resetEmail } from "@/lib/mail/templates";
import { emailSchema } from "../validation";
import { paginate, tableParams } from "../table";
import { canAssignRole } from "./roles";
import { INVITE_DAYS, RESET_MINUTES } from "../auth";
import type { Prisma, UserStatus } from "@/generated/prisma/client";

export const userListParams = tableParams(["name", "email", "last_login_at"] as const, "name");
const statusFilter = z.enum(["active", "invited", "disabled"]);

export type ManagedUser = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  status: UserStatus;
  lastLoginAt: string | null;
  createdAt: string;
  role: { id: string; key: string; name: string; allProperties: boolean } | null;
  properties: { id: string; name: string }[];
};

const userInclude = {
  memberships: {
    take: 1,
    include: {
      role: { include: { permissions: { where: { permission: "properties.all" } } } },
      propertyAccess: { include: { property: { select: { id: true, name: true } } } },
    },
  },
} satisfies Prisma.UserInclude;

type UserWithAccess = Prisma.UserGetPayload<{ include: typeof userInclude }>;

function toManaged(u: UserWithAccess): ManagedUser {
  const m = u.memberships[0];
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    status: u.status,
    lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
    createdAt: u.createdAt.toISOString(),
    role: m
      ? { id: m.role.id, key: m.role.key, name: m.role.name, allProperties: m.role.permissions.length > 0 }
      : null,
    properties: m
      ? m.propertyAccess.map((a) => a.property).sort((a, b) => a.name.localeCompare(b.name))
      : [],
  };
}

export async function listUsers(ctx: StaffContext, raw: Record<string, string>) {
  authorize(ctx, "users.view");
  const params = userListParams.parse(raw);
  const statuses = (raw.status ?? "")
    .split(",")
    .map((s) => statusFilter.safeParse(s))
    .flatMap((r) => (r.success ? [r.data] : []));
  const roleKeys = (raw.role ?? "").split(",").filter(Boolean).slice(0, 20);
  const where: Prisma.UserWhereInput = {
    memberships: {
      some: { companyId: ctx.companyId, ...(roleKeys.length ? { role: { key: { in: roleKeys } } } : {}) },
    },
    ...(params.search
      ? {
          OR: [
            { name: { contains: params.search, mode: "insensitive" } },
            { email: { contains: params.search, mode: "insensitive" } },
          ],
        }
      : {}),
    ...(statuses.length ? { status: { in: statuses } } : {}),
  };
  const dir = params.sort.desc ? "desc" : "asc";
  const orderBy: Prisma.UserOrderByWithRelationInput =
    params.sort.col === "email"
      ? { email: dir }
      : params.sort.col === "last_login_at"
        ? { lastLoginAt: { sort: dir, nulls: "last" } }
        : { name: dir };
  const [total, rows] = await Promise.all([
    db.user.count({ where }),
    db.user.findMany({
      where,
      orderBy: [orderBy, { id: "asc" }],
      skip: (params.page - 1) * params.per_page,
      take: params.per_page,
      include: userInclude,
    }),
  ]);
  return {
    ...paginate(rows.map(toManaged), total, params.page, params.per_page),
    params: { ...params, status: statuses.join(","), role: roleKeys.join(",") },
  };
}

export async function getUser(ctx: StaffContext, id: string): Promise<ManagedUser> {
  authorize(ctx, "users.view");
  const user = await db.user.findFirst({
    where: { id, memberships: { some: { companyId: ctx.companyId } } },
    include: userInclude,
  });
  if (!user) throw new NotFoundError();
  return toManaged(user);
}

/** Properties the actor can hand out (they cannot grant access they do not have). */
export async function assignableProperties(ctx: StaffContext) {
  const rows = await db.property.findMany({
    where: {
      companyId: ctx.companyId,
      deletedAt: null,
      ...(ctx.propertyScope.all ? {} : { id: { in: [...ctx.propertyScope.ids] } }),
    },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  return rows;
}

export class UserError extends Error {
  constructor(readonly fields: Record<string, string>) {
    super(Object.values(fields)[0]);
  }
}

export const userInput = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(100),
  email: emailSchema,
  roleId: z.string().min(1, "Choose a role."),
  propertyIds: z.array(z.string()).max(500).default([]),
});
export type UserInput = z.input<typeof userInput>;

async function resolveRoleAndProperties(ctx: StaffContext, roleId: string, propertyIds: string[]) {
  const role = await db.role.findFirst({
    where: { id: roleId, companyId: ctx.companyId, isActive: true },
    include: { permissions: true },
  });
  if (!role) throw new UserError({ roleId: "Choose a role." });
  const perms = role.permissions.map((p) => p.permission);
  if (!canAssignRole(ctx, role.key, perms)) throw new UserError({ roleId: "You cannot assign this role." });

  const unique = [...new Set(propertyIds)];
  const allProps = perms.includes("properties.all");
  if (allProps) return { role, propertyIds: [] as string[] };
  if (unique.some((id) => !canProperty(ctx, id))) {
    throw new UserError({ propertyIds: "You can only assign properties you have access to." });
  }
  const found = await db.property.count({ where: { id: { in: unique }, companyId: ctx.companyId } });
  if (found !== unique.length) throw new UserError({ propertyIds: "One of the properties no longer exists." });
  return { role, propertyIds: unique };
}

async function issueInvitation(ctx: StaffContext, user: { id: string; email: string; name: string }) {
  const token = newToken();
  await db.invitation.updateMany({
    where: { userId: user.id, acceptedAt: null, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  await db.invitation.create({
    data: {
      companyId: ctx.companyId,
      userId: user.id,
      email: user.email,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000),
      invitedById: ctx.userId,
    },
  });
  const company = await db.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select: { name: true } });
  const ok = await sendMail(
    inviteEmail({
      to: user.email,
      name: user.name,
      inviterName: ctx.name,
      companyName: company.name,
      url: `${env().APP_URL}/invite/${token}`,
      days: INVITE_DAYS,
    }),
  );
  return reallySent(ok);
}

export async function inviteUser(ctx: StaffContext, input: UserInput, ip?: string) {
  authorize(ctx, "users.invite");
  const data = userInput.parse(input);
  const existing = await db.user.findUnique({ where: { email: data.email } });
  if (existing) throw new UserError({ email: "A user with this email already exists." });
  const { role, propertyIds } = await resolveRoleAndProperties(ctx, data.roleId, data.propertyIds);

  const user = await db.user.create({
    data: {
      email: data.email,
      name: data.name,
      status: "invited",
      memberships: {
        create: {
          companyId: ctx.companyId,
          roleId: role.id,
          propertyAccess: { create: propertyIds.map((propertyId) => ({ propertyId })) },
        },
      },
    },
  });
  const mailed = await issueInvitation(ctx, user);
  await audit({
    action: "users.invite",
    actorId: ctx.userId,
    companyId: ctx.companyId,
    targetType: "user",
    targetId: user.id,
    meta: { role: role.key, propertyIds },
    ip,
  });
  return { user, mailed };
}

async function loadTarget(ctx: StaffContext, id: string) {
  const user = await db.user.findFirst({
    where: { id, memberships: { some: { companyId: ctx.companyId } } },
    include: { memberships: { where: { companyId: ctx.companyId }, include: { role: { include: { permissions: true } } } } },
  });
  if (!user) throw new NotFoundError();
  return { user, membership: user.memberships[0] };
}

async function activeOwnerCount(companyId: string) {
  return db.membership.count({ where: { companyId, role: { key: "owner" }, user: { status: "active" } } });
}

function guardOwnerTarget(ctx: StaffContext, targetRoleKey: string) {
  if (targetRoleKey === "owner" && ctx.role.key !== "owner") {
    throw new ForbiddenError("Only an owner can change another owner.");
  }
}

export async function updateUser(ctx: StaffContext, id: string, input: Omit<UserInput, "email">, ip?: string) {
  authorize(ctx, "users.update");
  const { user, membership } = await loadTarget(ctx, id);
  guardOwnerTarget(ctx, membership.role.key);
  if (!membership.role.permissions.every((p) => ctx.permissions.has(p.permission))) {
    throw new ForbiddenError("You cannot change a user who has more access than you.");
  }
  const data = userInput.omit({ email: true }).parse(input);
  const { role, propertyIds } = await resolveRoleAndProperties(ctx, data.roleId, data.propertyIds);

  if (user.id === ctx.userId && role.id !== membership.roleId) {
    throw new UserError({ roleId: "You cannot change your own role." });
  }
  if (membership.role.key === "owner" && role.key !== "owner" && user.status === "active") {
    if ((await activeOwnerCount(ctx.companyId)) <= 1) throw new UserError({ roleId: "The company needs at least one owner." });
  }

  // Keep access rows for properties the actor cannot see (they were not shown in the form).
  const hidden = ctx.propertyScope.all
    ? []
    : (
        await db.propertyAccess.findMany({ where: { membershipId: membership.id }, select: { propertyId: true } })
      )
        .map((a) => a.propertyId)
        .filter((pid) => !canProperty(ctx, pid));
  const finalIds = role.permissions.some((p) => p.permission === "properties.all") ? [] : [...new Set([...propertyIds, ...hidden])];

  await db.$transaction([
    db.user.update({ where: { id }, data: { name: data.name } }),
    db.membership.update({ where: { id: membership.id }, data: { roleId: role.id } }),
    db.propertyAccess.deleteMany({ where: { membershipId: membership.id } }),
    db.propertyAccess.createMany({ data: finalIds.map((propertyId) => ({ membershipId: membership.id, propertyId })) }),
  ]);
  await audit({
    action: "users.update",
    actorId: ctx.userId,
    companyId: ctx.companyId,
    targetType: "user",
    targetId: id,
    meta: { role: role.key, propertyIds: finalIds },
    ip,
  });
}

export async function disableUser(ctx: StaffContext, id: string, ip?: string) {
  authorize(ctx, "users.disable");
  const { user, membership } = await loadTarget(ctx, id);
  if (user.id === ctx.userId) throw new UserError({ form: "You cannot disable your own access." });
  guardOwnerTarget(ctx, membership.role.key);
  if (membership.role.key === "owner" && user.status === "active" && (await activeOwnerCount(ctx.companyId)) <= 1) {
    throw new UserError({ form: "The company needs at least one active owner." });
  }
  await db.$transaction([
    db.user.update({ where: { id }, data: { status: "disabled" } }),
    db.invitation.updateMany({ where: { userId: id, acceptedAt: null, revokedAt: null }, data: { revokedAt: new Date() } }),
  ]);
  await revokeUserSessions(id);
  await audit({ action: "users.disable", actorId: ctx.userId, companyId: ctx.companyId, targetType: "user", targetId: id, ip });
}

/** Restore a disabled user: active if they had set a password, otherwise back to invited. */
export async function restoreUser(ctx: StaffContext, id: string, ip?: string) {
  authorize(ctx, "users.disable");
  const { user, membership } = await loadTarget(ctx, id);
  guardOwnerTarget(ctx, membership.role.key);
  if (user.status !== "disabled") return;
  const status: UserStatus = user.passwordHash ? "active" : "invited";
  await db.user.update({ where: { id }, data: { status, failedLoginCount: 0, lockedUntil: null } });
  if (status === "invited") await issueInvitation(ctx, user);
  await audit({ action: "users.restore", actorId: ctx.userId, companyId: ctx.companyId, targetType: "user", targetId: id, ip });
}

export async function resendInvitation(ctx: StaffContext, id: string, ip?: string) {
  authorize(ctx, "users.invite");
  const { user } = await loadTarget(ctx, id);
  if (user.status !== "invited") throw new UserError({ form: "This user has already accepted their invitation." });
  const mailed = await issueInvitation(ctx, user);
  await audit({ action: "users.invite_resent", actorId: ctx.userId, companyId: ctx.companyId, targetType: "user", targetId: id, ip });
  return mailed;
}

export async function sendPasswordReset(ctx: StaffContext, id: string, ip?: string) {
  authorize(ctx, "users.update");
  const { user, membership } = await loadTarget(ctx, id);
  guardOwnerTarget(ctx, membership.role.key);
  if (user.status !== "active") throw new UserError({ form: "Only active users can reset their password." });
  const token = newToken();
  await db.$transaction([
    db.passwordReset.updateMany({ where: { userId: id, usedAt: null }, data: { usedAt: new Date() } }),
    db.passwordReset.create({
      data: { userId: id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + RESET_MINUTES * 60_000) },
    }),
  ]);
  const ok = await sendMail(
    resetEmail({ to: user.email, name: user.name, url: `${env().APP_URL}/reset-password/${token}`, minutes: RESET_MINUTES }),
  );
  await audit({ action: "users.reset_sent", actorId: ctx.userId, companyId: ctx.companyId, targetType: "user", targetId: id, ip });
  return reallySent(ok);
}
