"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getStaffContext } from "@/lib/auth/session";
import { UnauthenticatedError } from "@/lib/permissions/context";
import { requestMeta } from "@/lib/request";
import { toFormState } from "@/server/action-result";
import type { FormState } from "@/server/validation";
import {
  disableUser,
  inviteUser,
  resendInvitation,
  restoreUser,
  sendPasswordReset,
  updateUser,
} from "@/server/admin/users";
import { cloneRole, createRole, deleteRole, updateRole } from "@/server/admin/roles";

const id = z.string().min(1).max(50);

async function session() {
  const ctx = await getStaffContext();
  if (!ctx) throw new UnauthenticatedError();
  const { ip } = await requestMeta();
  return { ctx, ip };
}

const userForm = z.object({
  name: z.string(),
  email: z.string().optional(),
  roleId: z.string(),
  propertyIds: z.array(z.string()),
});

function readUserForm(fd: FormData) {
  return userForm.parse({
    name: fd.get("name") ?? "",
    email: fd.get("email") ?? undefined,
    roleId: fd.get("roleId") ?? "",
    propertyIds: fd.getAll("propertyIds").map(String),
  });
}

export async function inviteUserAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const { ctx, ip } = await session();
    const input = readUserForm(fd);
    const { mailed } = await inviteUser(ctx, { ...input, email: input.email ?? "" }, ip);
    revalidatePath("/admin/users");
    return { ok: true, warn: !mailed, message: mailed ? "Invitation sent." : "User added, but the email could not be sent. Try Resend Invite Link." };
  } catch (e) {
    return toFormState(e);
  }
}

export async function updateUserAction(userId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const { ctx, ip } = await session();
    const { name, roleId, propertyIds } = readUserForm(fd);
    await updateUser(ctx, id.parse(userId), { name, roleId, propertyIds }, ip);
    revalidatePath("/admin/users");
    revalidatePath(`/admin/users/${userId}`);
    return { ok: true, message: "User updated." };
  } catch (e) {
    return toFormState(e);
  }
}

const userOps = {
  disable: { fn: disableUser, done: "Access disabled." },
  restore: { fn: restoreUser, done: "Access restored." },
  resend: { fn: resendInvitation, done: "Invitation sent." },
  reset: { fn: sendPasswordReset, done: "Password reset link sent." },
} as const;

export async function userOperationAction(op: keyof typeof userOps, userId: string): Promise<FormState> {
  try {
    const { ctx, ip } = await session();
    const which = z.enum(["disable", "restore", "resend", "reset"]).parse(op);
    const result = await userOps[which].fn(ctx, id.parse(userId), ip);
    revalidatePath("/admin/users");
    revalidatePath(`/admin/users/${userId}`);
    if (result === false) return { errors: { form: "The email could not be sent. Check the mail settings." } };
    return { ok: true, message: userOps[which].done };
  } catch (e) {
    return toFormState(e);
  }
}

function readRoleForm(fd: FormData) {
  return {
    key: String(fd.get("key") ?? ""),
    name: String(fd.get("name") ?? ""),
    description: String(fd.get("description") ?? ""),
    color: String(fd.get("color") ?? ""),
    isActive: fd.get("isActive") === "on",
    permissions: fd.getAll("permissions").map(String),
  };
}

export async function createRoleAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const { ctx, ip } = await session();
    await createRole(ctx, readRoleForm(fd), ip);
  } catch (e) {
    return { ...toFormState(e), values: { key: String(fd.get("key") ?? ""), name: String(fd.get("name") ?? "") } };
  }
  revalidatePath("/admin/roles");
  redirect("/admin/roles?status=created");
}

export async function updateRoleAction(roleId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const { ctx, ip } = await session();
    const { key: _key, ...rest } = readRoleForm(fd);
    void _key;
    await updateRole(ctx, id.parse(roleId), rest, ip);
  } catch (e) {
    return toFormState(e);
  }
  revalidatePath("/admin/roles");
  redirect("/admin/roles?status=updated");
}

export async function cloneRoleAction(roleId: string, key: string): Promise<FormState> {
  try {
    const { ctx, ip } = await session();
    await cloneRole(ctx, id.parse(roleId), z.string().max(60).parse(key), ip);
    revalidatePath("/admin/roles");
    return { ok: true, message: "Role cloned." };
  } catch (e) {
    return toFormState(e);
  }
}

export async function deleteRoleAction(roleId: string): Promise<FormState> {
  try {
    const { ctx, ip } = await session();
    await deleteRole(ctx, id.parse(roleId), ip);
    revalidatePath("/admin/roles");
    return { ok: true, message: "Role deleted." };
  } catch (e) {
    return toFormState(e);
  }
}
