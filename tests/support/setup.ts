import "dotenv/config";
import { tmpdir } from "node:os";
import path from "node:path";
import { vi } from "vitest";

// Point the app at the test database and deterministic settings before any app module loads.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL!;
process.env.MAIL_DRIVER = "memory";
process.env.APP_URL = "http://localhost:3100";
process.env.CRON_SECRET = "test-cron-secret-0123456789";
process.env.STORAGE_DRIVER = "local";
process.env.STORAGE_LOCAL_DIR = path.join(tmpdir(), "rentals-test-storage");

/** A cookie jar standing in for next/headers cookies() in server actions and loaders. */
export const jar = new Map<string, string>();
export const requestHeaders = new Headers({ "x-forwarded-for": "203.0.113.7", "user-agent": "vitest" });

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    has: (name: string) => jar.has(name),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
  }),
  headers: async () => requestHeaders,
}));

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {} }));
