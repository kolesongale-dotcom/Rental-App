import "server-only";
import { db } from "@/lib/db";
import { forgetOldFailedMail } from "@/lib/mail";
import { expireLeases, generateAllInvoices } from "./lt/invoice-engine";
import { sendDueReminders } from "./lt/reminders";
import { chargeLateFees } from "./lt/late-fees";
import { generateRecurringExpenses } from "./lt/expenses";
import { runStayJobs } from "./st/booking";
import { runNoticeJob } from "./notices-job";

/**
 * Scheduled jobs. Each takes a Postgres advisory lock so two runners (cron
 * endpoint + in-container timer, or two replicas) never overlap, and each is
 * idempotent (running twice never double-bills: unique invoice keys + per-lease locks).
 */
export const JOBS = {
  cleanup: async () => {
    const now = new Date();
    const [sessions, resets, limits] = await Promise.all([
      db.session.deleteMany({ where: { expiresAt: { lt: now } } }),
      db.passwordReset.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - 7 * 86_400_000) } } }),
      db.rateLimit.deleteMany({ where: { windowEnd: { lt: now } } }),
    ]);
    await forgetOldFailedMail(now);
    return { sessions: sessions.count, resets: resets.count, rateLimits: limits.count };
  },
  /** Daily (01:00 in OpenKOS): expire ended leases, then create rent invoices up to the horizon. */
  invoices: async () => {
    const expired = await expireLeases();
    const { created, leases } = await generateAllInvoices();
    return { expiredLeases: expired, invoicesCreated: created, activeLeases: leases };
  },
  /** Rent reminder emails (only for companies that turned them on). Each reminder is sent once (ReminderLog key). */
  reminders: async () => sendDueReminders(),
  /** Late fees (D-073): from 8 a.m., once per unpaid rent invoice past its grace period, with a notice to everyone on the lease. */
  lateFees: async () => chargeLateFees(),
  /** Record recurring bills that are due (once per date: unique recurringExpenseId + date). */
  expenses: async () => generateRecurringExpenses(),
  /** Every 15 minutes: expire old stay quotes; one reminder per confirmed stay whose payment is past due (D-022);
   *  give confirmed stays anything they are missing (agreement, deposit record, turnover clean) and tidy closed ones (D-065..D-067). */
  stays: async () => runStayJobs(),
  /** In-app notices on a schedule (D-084): late rent, leases ending, holds about to release, deposits, unsigned agreements, the Outbox, and Wednesday's weekly report. Each is keyed, so hourly runs never repeat one. */
  notices: async () => runNoticeJob(),
} as const;

export type JobName = keyof typeof JOBS;

function lockKey(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) | 0;
  return h;
}

export async function runJob(name: JobName) {
  const key = lockKey(`job:${name}`);
  return db.$transaction(async (tx) => {
    const [{ locked }] = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${key}::int) AS locked`;
    if (!locked) return { skipped: true as const };
    const result = await JOBS[name]();
    return { skipped: false as const, result };
  }, { timeout: 300_000 });
}
