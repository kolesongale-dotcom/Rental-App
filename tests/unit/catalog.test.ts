import { describe, expect, it } from "vitest";
import { ALL_PERMISSIONS, PERMISSION_GROUPS, ROLE_TEMPLATES, SYSTEM_ROLES, isPermission } from "@/lib/permissions/catalog";

describe("permission catalog", () => {
  it("has unique keys in area.action form", () => {
    expect(new Set(ALL_PERMISSIONS).size).toBe(ALL_PERMISSIONS.length);
    for (const p of ALL_PERMISSIONS) expect(p).toMatch(/^[a-z_]+(\.[a-z_]+)+$/);
  });

  it("has no channel permissions (D-018)", () => {
    expect(ALL_PERMISSIONS.some((p) => p.startsWith("channels."))).toBe(false);
  });

  it("system and template roles only use catalog permissions", () => {
    for (const r of [...SYSTEM_ROLES, ...ROLE_TEMPLATES]) {
      for (const p of r.permissions) expect(isPermission(p), `${r.key}: ${p}`).toBe(true);
    }
  });

  it("owner and admin hold everything; manager has no admin area and no all-properties", () => {
    const byKey = Object.fromEntries(SYSTEM_ROLES.map((r) => [r.key, new Set(r.permissions)]));
    expect(byKey.owner.size).toBe(ALL_PERMISSIONS.length);
    expect(byKey.admin.size).toBe(ALL_PERMISSIONS.length);
    for (const p of PERMISSION_GROUPS.find((g) => g.key === "admin")!.permissions) {
      if (p.key !== "exports.run") expect(byKey.manager.has(p.key), p.key).toBe(false);
      expect(byKey.staff.has(p.key), p.key).toBe(false);
    }
    expect(byKey.manager.has("properties.all")).toBe(false);
    expect(byKey.staff.has("properties.all")).toBe(false);
  });

  it("staff cannot move money", () => {
    const staff = new Set(SYSTEM_ROLES.find((r) => r.key === "staff")!.permissions);
    for (const p of ["payments.create", "payments.void", "invoices.adjust", "invoices.void", "st.payments.manage", "expenses.create"]) {
      expect(staff.has(p), p).toBe(false);
    }
  });
});
