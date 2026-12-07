import { describe, expect, it } from "vitest";
import { authorize, can, canProperty, canUseModule, resolveScope } from "@/lib/permissions/authorize";
import { ForbiddenError, NotFoundError } from "@/lib/permissions/context";
import { canAssignRole } from "@/lib/permissions/assign";

const ctx = (perms: string[], ids: string[] | "all") => ({
  permissions: new Set(perms),
  propertyScope: ids === "all" ? ({ all: true } as const) : ({ all: false, ids } as const),
  role: { id: "r", key: "custom", name: "Custom", isSystem: false },
});

describe("authorize", () => {
  it("throws Forbidden without the permission", () => {
    expect(() => authorize(ctx([], "all"), "properties.view")).toThrow(ForbiddenError);
  });

  it("throws NotFound for a property outside the scope", () => {
    expect(() => authorize(ctx(["properties.view"], ["A"]), "properties.view", { propertyId: "B" })).toThrow(NotFoundError);
  });

  it("passes for an accessible property", () => {
    expect(() => authorize(ctx(["properties.view"], ["A"]), "properties.view", { propertyId: "A" })).not.toThrow();
  });

  it("all-properties scope accepts any property", () => {
    expect(canProperty(ctx([], "all"), "anything")).toBe(true);
  });

  it("resolveScope: properties.all wins, otherwise the listed ids; empty list means none", () => {
    expect(resolveScope(new Set(["properties.all"]), ["A"])).toEqual({ all: true });
    expect(resolveScope(new Set(), ["A"])).toEqual({ all: false, ids: ["A"] });
    expect(resolveScope(new Set(), [])).toEqual({ all: false, ids: [] });
  });

  it("module visibility follows any permission in the group", () => {
    expect(canUseModule(ctx(["leases.view"], []), "lt")).toBe(true);
    expect(canUseModule(ctx(["leases.view"], []), "st")).toBe(false);
    expect(canUseModule(ctx(["audit.view"], []), "admin")).toBe(true);
    expect(can(ctx(["audit.view"], []), "users.view")).toBe(false);
  });

  it("no privilege escalation when assigning roles", () => {
    const admin = { ...ctx(["users.update", "leases.view"], "all"), role: { id: "a", key: "admin", name: "Admin", isSystem: true } };
    expect(canAssignRole(admin, "owner", [])).toBe(false);
    expect(canAssignRole(admin, "custom", ["leases.view"])).toBe(true);
    expect(canAssignRole(admin, "custom", ["leases.view", "payments.void"])).toBe(false);
  });
});
