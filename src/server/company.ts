import "server-only";
import { db } from "@/lib/db";
import { todayIn, type ISODate } from "@/lib/dates";
import type { Prisma } from "@/generated/prisma/client";

type Tx = Prisma.TransactionClient;

// Company settings are read with the plain client: callers may pass a property-scoped
// transaction, which (by design) refuses models that are not property data.
export async function companyTimeZone(companyId: string): Promise<string> {
  const c = await db.company.findUnique({ where: { id: companyId }, select: { timeZone: true } });
  return c?.timeZone ?? "America/New_York";
}

/** Today's calendar date for the company (risk R-9: never the server's UTC date). */
export async function companyToday(companyId: string): Promise<ISODate> {
  return todayIn(await companyTimeZone(companyId));
}

/** Atomically allocate the next value of a per-company sequence. */
export async function nextCounter(tx: Pick<Tx, "$queryRaw">, companyId: string, key: string): Promise<number> {
  const rows = await tx.$queryRaw<{ value: number }[]>`
    INSERT INTO "Counter" ("companyId", "key", "value") VALUES (${companyId}, ${key}, 1)
    ON CONFLICT ("companyId", "key") DO UPDATE SET "value" = "Counter"."value" + 1
    RETURNING "value"`;
  return rows[0].value;
}

/** "LSE-2027-0001" style numbers. */
export async function nextNumber(tx: Pick<Tx, "$queryRaw">, companyId: string, kind: "lease" | "invoice" | "receipt" | "ticket", year: number) {
  const company = await db.company.findUniqueOrThrow({
    where: { id: companyId },
    select: { leasePrefix: true, invoicePrefix: true, receiptPrefix: true, ticketPrefix: true },
  });
  const prefix = { lease: company.leasePrefix, invoice: company.invoicePrefix, receipt: company.receiptPrefix, ticket: company.ticketPrefix }[kind];
  const n = await nextCounter(tx, companyId, `${kind}:${year}`);
  return `${prefix}-${year}-${String(n).padStart(4, "0")}`;
}

export function slugify(s: string) {
  return (
    s
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/[\s_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "item"
  );
}
