import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { ForbiddenError, NotFoundError } from "@/lib/permissions/context";
import { disableUser, inviteUser, listUsers, updateUser } from "@/server/admin/users";
import { cloneRole, createRole, deleteRole, updateRole } from "@/server/admin/roles";
import { userOperationAction, inviteUserAction } from "@/app/(staff)/admin/actions";
import { buildWorld, signIn } from "../support/fixtures";

let w: Awaited<ReturnType<typeof buildWorld>>;
beforeEach(async () => {
  w = await buildWorld();
});

describe("user administration", () => {
  it("a manager (no user permissions) is refused by the server action", async () => {
    await signIn(w.managerA.id); // cookie jar → manager
    const res = await userOperationAction("disable", w.staffNone.id);
    expect(res.errors?.form).toMatch(/permission/);
    expect((await db.user.findUniqueOrThrow({ where: { id: w.staffNone.id } })).status).toBe("active");
  });

  it("an area admin limited to Property A cannot grant Property B", async () => {
    const { ctx } = await signIn(w.areaAdminA.id);
    await expect(
      inviteUser(ctx, { name: "X", email: "x@test.dev", roleId: w.roles.staff, propertyIds: [w.propB.id] }),
    ).rejects.toThrow(/only assign properties you have access to/);
    // ...and the server action reports it as a field error
    const fd = new FormData();
    fd.set("name", "X");
    fd.set("email", "x@test.dev");
    fd.set("roleId", w.roles.staff);
    fd.append("propertyIds", w.propB.id);
    const res = await inviteUserAction({}, fd);
    expect(res.errors?.propertyIds).toBeTruthy();
    expect(await db.user.count({ where: { email: "x@test.dev" } })).toBe(0);
  });

  it("an area admin cannot hand out roles with more access than they have", async () => {
    const { ctx } = await signIn(w.areaAdminA.id);
    await expect(inviteUser(ctx, { name: "Y", email: "y@test.dev", roleId: w.roles.admin, propertyIds: [] })).rejects.toThrow(
      /cannot assign this role/,
    );
  });

  it("an area admin cannot edit a user who has more access (the owner)", async () => {
    const { ctx } = await signIn(w.areaAdminA.id);
    await expect(updateUser(ctx, w.owner.id, { name: "Hacked", roleId: w.roles.staff, propertyIds: [] })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it("editing keeps access rows the editor cannot see", async () => {
    await db.propertyAccess.create({
      data: { membershipId: (await db.membership.findFirstOrThrow({ where: { userId: w.staffNone.id } })).id, propertyId: w.propB.id },
    });
    const { ctx } = await signIn(w.areaAdminA.id);
    await updateUser(ctx, w.staffNone.id, { name: "Sam Staff", roleId: w.roles.staff, propertyIds: [w.propA.id] });
    const access = await db.propertyAccess.findMany({ where: { membership: { userId: w.staffNone.id } } });
    expect(access.map((a) => a.propertyId).sort()).toEqual([w.propA.id, w.propB.id].sort());
  });

  it("only an owner can make someone an owner, the last owner stays, nobody changes their own role", async () => {
    const { ctx: owner } = await signIn(w.owner.id);
    await expect(updateUser(owner, w.owner.id, { name: "Olive", roleId: w.roles.admin, propertyIds: [] })).rejects.toThrow(
      /own role/,
    );
    await expect(disableUser(owner, w.owner.id)).rejects.toThrow(/own access/);
    await updateUser(owner, w.managerA.id, { name: "Mia", roleId: w.roles.owner, propertyIds: [] });
    expect((await db.membership.findFirstOrThrow({ where: { userId: w.managerA.id }, include: { role: true } })).role.key).toBe("owner");
  });

  it("lists only users in the company, with search and status filters", async () => {
    const { ctx } = await signIn(w.owner.id);
    const all = await listUsers(ctx, {});
    expect(all.total).toBe(4);
    expect((await listUsers(ctx, { search: "mia" })).data.map((u) => u.email)).toEqual(["manager@test.dev"]);
    expect((await listUsers(ctx, { status: "invited" })).total).toBe(0);
    expect((await listUsers(ctx, { sort: "-email", per_page: "10" })).data[0].email).toBe("staff@test.dev");
  });

  it("user ids from another company are not found", async () => {
    const other = await db.company.create({ data: { name: "Other" } });
    const role = await db.role.create({ data: { companyId: other.id, key: "owner", name: "Owner" } });
    const stranger = await db.user.create({
      data: { email: "stranger@else.dev", name: "Stranger", status: "active", memberships: { create: { companyId: other.id, roleId: role.id } } },
    });
    const { ctx } = await signIn(w.owner.id);
    await expect(disableUser(ctx, stranger.id)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("roles", () => {
  it("creates, updates, clones and deletes a custom role, with audit entries", async () => {
    const { ctx } = await signIn(w.owner.id);
    const role = await createRole(ctx, { key: "leasing", name: "Leasing", permissions: ["leases.view", "tenants.view"] });
    await updateRole(ctx, role.id, { name: "Leasing Staff", permissions: ["leases.view"], isActive: true });
    const copy = await cloneRole(ctx, role.id, "leasing-copy");
    expect((await db.rolePermission.findMany({ where: { roleId: copy.id } })).map((p) => p.permission)).toEqual(["leases.view"]);
    await deleteRole(ctx, copy.id);
    expect(await db.role.count({ where: { key: "leasing-copy" } })).toBe(0);
    expect(await db.auditLog.count({ where: { action: { startsWith: "roles." } } })).toBe(4);
  });

  it("system roles cannot be edited or deleted; roles in use cannot be deleted", async () => {
    const { ctx } = await signIn(w.owner.id);
    await expect(updateRole(ctx, w.roles.staff, { name: "x", permissions: [] })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(deleteRole(ctx, w.roles.manager)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(deleteRole(ctx, w.roles["area-admin"])).rejects.toThrow(/Move this role/);
  });

  it("nobody can grant permissions they do not hold, or unknown ones", async () => {
    const { ctx } = await signIn(w.areaAdminA.id);
    await expect(createRole(ctx, { key: "sneaky", name: "Sneaky", permissions: ["payments.void"] })).rejects.toThrow(/permissions you have/);
    await expect(createRole(ctx, { key: "sneaky", name: "Sneaky", permissions: ["root.everything"] })).rejects.toThrow(/Unknown/);
    await expect(createRole(ctx, { key: "owner", name: "Owner 2", permissions: [] })).rejects.toThrow(/reserved/);
  });
});
