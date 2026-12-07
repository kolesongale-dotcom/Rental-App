import "server-only";
import { db } from "@/lib/db";

export type RateLimitResult = { ok: boolean; remaining: number; retryAfterSeconds: number };

/**
 * Fixed-window counter in Postgres (no Redis). One atomic upsert per hit.
 * `key` should include the action and the subject, e.g. `login:ip:1.2.3.4`.
 */
export async function hit(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
  const rows = await db.$queryRaw<{ count: number; windowEnd: Date }[]>`
    INSERT INTO "RateLimit" ("key", "count", "windowEnd")
    VALUES (${key}, 1, now() + make_interval(secs => ${windowSeconds}))
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "RateLimit"."windowEnd" < now() THEN 1 ELSE "RateLimit"."count" + 1 END,
      "windowEnd" = CASE WHEN "RateLimit"."windowEnd" < now()
                         THEN now() + make_interval(secs => ${windowSeconds})
                         ELSE "RateLimit"."windowEnd" END
    RETURNING "count", "windowEnd"`;
  const row = rows[0];
  const retryAfterSeconds = Math.max(0, Math.ceil((row.windowEnd.getTime() - Date.now()) / 1000));
  return { ok: row.count <= limit, remaining: Math.max(0, limit - row.count), retryAfterSeconds };
}

export async function clear(key: string) {
  await db.rateLimit.deleteMany({ where: { key } });
}
