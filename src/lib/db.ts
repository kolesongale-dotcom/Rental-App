import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

function createClient() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

type Client = ReturnType<typeof createClient>;
const globalForPrisma = globalThis as unknown as { prisma?: Client; prismaClass?: unknown };

function client(): Client {
  // In development the client is kept across reloads; after `prisma generate` the class changes,
  // so the old client (which doesn't know new tables) is closed and replaced without a restart.
  if (globalForPrisma.prisma && globalForPrisma.prismaClass !== PrismaClient) {
    void globalForPrisma.prisma.$disconnect().catch(() => {});
    globalForPrisma.prisma = undefined;
  }
  globalForPrisma.prisma ??= createClient();
  globalForPrisma.prismaClass = PrismaClient;
  return globalForPrisma.prisma;
}

/**
 * Unscoped client, created on first use (so `next build` needs no database).
 * Property-scoped models must be read and written through `scopedDb(ctx)`
 * (src/lib/permissions/scoped.ts); only auth, admin and the seed use this directly.
 */
export const db: Client = new Proxy({} as Client, {
  get(_target, prop) {
    const c = client();
    const value = Reflect.get(c, prop, c);
    return typeof value === "function" ? value.bind(c) : value;
  },
});
