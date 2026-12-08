/**
 * First-run setup for a real deployment (D-078): creates the company, the system roles and the
 * owner's account, then prints a one-time link for the owner to choose a password. No demo data,
 * and no password in any setting.
 *
 *   SETUP_COMPANY_NAME="Gale Rentals" SETUP_OWNER_NAME="..." SETUP_OWNER_EMAIL="..." npx tsx prisma/setup.ts
 *
 * Safe to run again: if the company exists it changes nothing, except that an owner who never
 * used their link gets a fresh one (the old one stops working).
 */
import "dotenv/config";
import { createHmac, randomBytes } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { SYSTEM_ROLES } from "../src/lib/permissions/catalog";

const INVITE_DAYS = 7;
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

function need(name: string) {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`setup: set ${name}`);
  return v;
}

/** Same keyed hash as src/lib/auth/tokens.ts, so the app accepts the link. */
const hashToken = (token: string) => createHmac("sha256", need("SESSION_SECRET")).update(token).digest("hex");

async function inviteLink(companyId: string, userId: string, email: string) {
  const token = randomBytes(32).toString("base64url");
  await db.invitation.updateMany({ where: { userId, acceptedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
  await db.invitation.create({ data: { companyId, userId, email, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000) } });
  return `${need("APP_URL").replace(/\/$/, "")}/invite/${token}`;
}

function announce(url: string) {
  console.info(`\n──── Rentals setup ────\nOpen this link to choose the owner's password (works once, for ${INVITE_DAYS} days):\n\n${url}\n───────────────────────\n`);
}

async function main() {
  const existing = await db.company.findFirst({ select: { id: true, name: true } });
  if (existing) {
    const owner = await db.membership.findFirst({
      where: { companyId: existing.id, role: { key: "owner" } },
      select: { user: { select: { id: true, email: true, status: true } } },
      orderBy: { createdAt: "asc" },
    });
    if (owner?.user.status === "invited") announce(await inviteLink(existing.id, owner.user.id, owner.user.email));
    else console.info(`setup: "${existing.name}" is already set up; nothing to do.`);
    return;
  }
  const companyName = need("SETUP_COMPANY_NAME");
  const ownerName = need("SETUP_OWNER_NAME");
  const ownerEmail = need("SETUP_OWNER_EMAIL").toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) throw new Error("setup: SETUP_OWNER_EMAIL is not an email address");

  const { company, userId } = await db.$transaction(async (tx) => {
    const company = await tx.company.create({ data: { name: companyName, guestSiteName: companyName, timeZone: process.env.SETUP_TIME_ZONE || "America/New_York" } });
    let ownerRoleId = "";
    for (const r of SYSTEM_ROLES) {
      const role = await tx.role.create({
        data: { companyId: company.id, key: r.key, name: r.name, description: r.description, color: r.color, isSystem: true, permissions: { create: r.permissions.map((permission) => ({ permission })) } },
      });
      if (r.key === "owner") ownerRoleId = role.id;
    }
    const user = await tx.user.upsert({
      where: { email: ownerEmail },
      create: { email: ownerEmail, name: ownerName, status: "invited" },
      update: {},
    });
    await tx.membership.create({ data: { companyId: company.id, userId: user.id, roleId: ownerRoleId } });
    await tx.auditLog.create({ data: { action: "setup.company_created", companyId: company.id, targetType: "company", targetId: company.id } });
    return { company, userId: user.id };
  });
  console.info(`setup: created "${company.name}" with the owner ${ownerEmail}.`);
  announce(await inviteLink(company.id, userId, ownerEmail));
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
