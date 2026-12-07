/**
 * Demo seed: one company, system roles, fake staff, and PA/NJ properties with
 * 3 long-term and 3 short-term units. Idempotent: does nothing if the company
 * already exists. All names, emails and addresses are made up.
 */
import "dotenv/config";
import { randomBytes } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { SYSTEM_ROLES } from "../src/lib/permissions/catalog";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

async function main() {
  if (await db.company.findFirst()) {
    console.info("seed: company exists, skipping");
    return;
  }
  const password = process.env.SEED_PASSWORD || randomBytes(9).toString("base64url");
  const passwordHash = await hash(password, { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 });

  const company = await db.company.create({
    data: {
      name: "Rentals",
      email: "office@example.com",
      phone: "(215) 555-0142",
      address1: "100 Market St",
      city: "Doylestown",
      state: "PA",
      zip: "18901",
      timeZone: "America/New_York",
      guestSiteName: "Rentals",
    },
  });

  const roles: Record<string, string> = {};
  for (const r of SYSTEM_ROLES) {
    const role = await db.role.create({
      data: {
        companyId: company.id,
        key: r.key,
        name: r.name,
        description: r.description,
        color: r.color,
        isSystem: true,
        permissions: { create: r.permissions.map((permission) => ({ permission })) },
      },
    });
    roles[r.key] = role.id;
  }

  const prop = (data: {
    name: string;
    slug: string;
    type: "single_family" | "duplex" | "multifamily" | "condo" | "townhouse" | "other";
    address1: string;
    city: string;
    state: string;
    zip: string;
    units: { name: string; slug: string; kind: "long_term" | "short_term"; capacity: number; bedrooms: number; bathroomsHalfUnits: number; squareFeet?: number; isWholeProperty?: boolean; status?: "available" | "occupied" }[];
  }) =>
    db.property.create({
      data: {
        companyId: company.id,
        name: data.name,
        slug: data.slug,
        type: data.type,
        address1: data.address1,
        city: data.city,
        state: data.state,
        zip: data.zip,
        units: { create: data.units },
      },
    });

  const maple = await prop({
    name: "Maple Street Duplex",
    slug: "maple-street-duplex",
    type: "duplex",
    address1: "412 Maple St",
    city: "Lancaster",
    state: "PA",
    zip: "17603",
    units: [
      { name: "Unit A", slug: "unit-a", kind: "long_term", capacity: 4, bedrooms: 2, bathroomsHalfUnits: 2, squareFeet: 950, status: "occupied" },
      { name: "Unit B", slug: "unit-b", kind: "long_term", capacity: 4, bedrooms: 2, bathroomsHalfUnits: 2, squareFeet: 950 },
    ],
  });
  await prop({
    name: "Cedar Lane House",
    slug: "cedar-lane-house",
    type: "single_family",
    address1: "88 Cedar Ln",
    city: "Doylestown",
    state: "PA",
    zip: "18901",
    units: [
      { name: "Main house", slug: "main-house", kind: "long_term", capacity: 6, bedrooms: 3, bathroomsHalfUnits: 5, squareFeet: 1800, isWholeProperty: true, status: "occupied" },
    ],
  });
  const shore = await prop({
    name: "Shore Cottages",
    slug: "shore-cottages",
    type: "multifamily",
    address1: "15 Ocean Ave",
    city: "Cape May",
    state: "NJ",
    zip: "08204",
    units: [
      { name: "Cottage 1", slug: "cottage-1", kind: "short_term", capacity: 4, bedrooms: 2, bathroomsHalfUnits: 2 },
      { name: "Cottage 2", slug: "cottage-2", kind: "short_term", capacity: 6, bedrooms: 3, bathroomsHalfUnits: 4 },
    ],
  });
  await prop({
    name: "Ridge Road Cabin",
    slug: "ridge-road-cabin",
    type: "single_family",
    address1: "7 Ridge Rd",
    city: "Lake Harmony",
    state: "PA",
    zip: "18624",
    units: [
      { name: "Cabin", slug: "cabin", kind: "short_term", capacity: 8, bedrooms: 4, bathroomsHalfUnits: 4, isWholeProperty: true },
    ],
  });

  const user = (email: string, name: string, roleKey: string, propertyIds: string[] = [], status: "active" | "invited" = "active") =>
    db.user.create({
      data: {
        email,
        name,
        status,
        passwordHash: status === "active" ? passwordHash : null,
        memberships: {
          create: {
            companyId: company.id,
            roleId: roles[roleKey],
            propertyAccess: { create: propertyIds.map((propertyId) => ({ propertyId })) },
          },
        },
      },
    });

  await user("owner@example.com", "Jane Carter", "owner");
  await user("admin@example.com", "Marcus Bell", "admin");
  await user("manager@example.com", "Priya Shah", "manager", [maple.id]);
  await user("staff@example.com", "Tom Reyes", "staff", [maple.id, shore.id]);
  await user("dana@example.com", "Dana Kim", "staff", [shore.id], "invited");

  console.info(
    `seed: created company, 4 properties (3 long-term + 3 short-term units) and 5 users.\n` +
      `      Sign in as owner@example.com, admin@example.com, manager@example.com or staff@example.com` +
      (process.env.SEED_PASSWORD ? " with SEED_PASSWORD." : ` with password: ${password}`),
  );
}

main()
  .then(() => db.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await db.$disconnect();
    process.exit(1);
  });
