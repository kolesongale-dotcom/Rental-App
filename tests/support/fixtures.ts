import { db } from "@/lib/db";
import { hashToken, newToken } from "@/lib/auth/tokens";
import { hashPassword } from "@/lib/auth/password";
import { contextFromToken, STAFF_COOKIE } from "@/lib/auth/session";
import { SYSTEM_ROLES } from "@/lib/permissions/catalog";
import { jar } from "./setup";

export const PASSWORD = "correct-horse-battery";

export async function resetDb() {
  const tables = await db.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await db.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);
  jar.clear();
}

/**
 * Two properties: A (one long-term unit) and B (one short-term unit), plus users:
 * owner (all), managerA (Manager, A only), areaAdminA (Staff permissions + user admin, A only),
 * staffNone (Staff, no properties).
 */
export async function buildWorld() {
  await resetDb();
  const company = await db.company.create({ data: { name: "Test Co" } });
  const roles: Record<string, string> = {};
  for (const r of SYSTEM_ROLES) {
    const role = await db.role.create({
      data: {
        companyId: company.id,
        key: r.key,
        name: r.name,
        isSystem: true,
        permissions: { create: r.permissions.map((permission) => ({ permission })) },
      },
    });
    roles[r.key] = role.id;
  }
  const areaAdmin = await db.role.create({
    data: {
      companyId: company.id,
      key: "area-admin",
      name: "Area Admin",
      permissions: {
        create: [...new Set([...SYSTEM_ROLES.find((r) => r.key === "staff")!.permissions, "users.view", "users.invite", "users.update", "users.disable", "roles.manage"])].map(
          (permission) => ({ permission }),
        ),
      },
    },
  });
  roles["area-admin"] = areaAdmin.id;

  const propA = await db.property.create({
    data: {
      companyId: company.id, name: "Alpha House", slug: "alpha", address1: "1 A St", city: "Lancaster", state: "PA", zip: "17601",
      units: { create: [{ name: "A1", slug: "a1", kind: "long_term" }] },
    },
    include: { units: true },
  });
  const propB = await db.property.create({
    data: {
      companyId: company.id, name: "Bravo Cottage", slug: "bravo", address1: "2 B St", city: "Cape May", state: "NJ", zip: "08204",
      units: { create: [{ name: "B1", slug: "b1", kind: "short_term" }] },
    },
    include: { units: true },
  });

  const passwordHash = await hashPassword(PASSWORD);
  const mk = (email: string, name: string, roleKey: string, propertyIds: string[] = []) =>
    db.user.create({
      data: {
        email, name, status: "active", passwordHash,
        memberships: {
          create: { companyId: company.id, roleId: roles[roleKey], propertyAccess: { create: propertyIds.map((propertyId) => ({ propertyId })) } },
        },
      },
    });

  const owner = await mk("owner@test.dev", "Olive Owner", "owner");
  const managerA = await mk("manager@test.dev", "Mia Manager", "manager", [propA.id]);
  const areaAdminA = await mk("areaadmin@test.dev", "Ari Admin", "area-admin", [propA.id]);
  const staffNone = await mk("staff@test.dev", "Sam Staff", "staff");

  return { company, roles, propA, propB, unitA: propA.units[0], unitB: propB.units[0], owner, managerA, areaAdminA, staffNone };
}

/** Create a real session row for a user and return its context and cookie token. */
export async function signIn(userId: string) {
  const token = newToken();
  await db.session.create({ data: { tokenHash: hashToken(token), userId, expiresAt: new Date(Date.now() + 3600_000) } });
  const ctx = await contextFromToken(token);
  if (!ctx) throw new Error("could not build context");
  jar.set(STAFF_COOKIE, token);
  return { ctx, token };
}

export function isNotFound(e: unknown) {
  return typeof e === "object" && e !== null && (e as { digest?: string }).digest === "NEXT_HTTP_ERROR_FALLBACK;404";
}
