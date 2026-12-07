import "dotenv/config";
import pg from "pg";

/**
 * The browser suite signs in from one address (localhost) more often than
 * the app's per-IP sign-in limit allows in 15 minutes. Start each run with
 * fresh sign-in counters in the dev database. The limits themselves are
 * unchanged and covered by integration tests.
 */
export default async function globalSetup() {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  await db.query(`DELETE FROM "RateLimit" WHERE key LIKE 'login:%' OR key LIKE 'portal-login:%' OR key LIKE 'stay-%'`);
  await db.end();
}
