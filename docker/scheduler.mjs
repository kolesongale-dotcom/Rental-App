// Optional in-container timer (DECISIONS D-013). Calls the protected cron
// endpoint; jobs take advisory locks, so an external cron hitting the same
// endpoint is harmless.
const port = process.env.PORT || 3000;
const secret = process.env.CRON_SECRET;
const JOBS = [
  { name: "cleanup", everyMinutes: 60 },
  { name: "invoices", everyMinutes: 60 }, // idempotent; hourly so a restart never misses a day
  { name: "reminders", everyMinutes: 60 }, // each reminder is logged once, so hourly runs never repeat one
  { name: "lateFees", everyMinutes: 60 }, // one fee per invoice (database guard), so hourly runs never repeat one
  { name: "expenses", everyMinutes: 60 }, // recurring bills: one expense per due date, so repeats are harmless
  { name: "stays", everyMinutes: 15 }, // quotes expire, stay payment reminders, unpaid holds released (D-074); all idempotent
  { name: "notices", everyMinutes: 60 }, // in-app notices on a schedule (D-084); each event once
];

async function run(name) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/cron/${name}`, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}` },
    });
    console.info(`[scheduler] ${name}: ${res.status}`);
  } catch (e) {
    console.error(`[scheduler] ${name} failed`, e.message);
  }
}

for (const job of JOBS) {
  setTimeout(() => run(job.name), 60_000);
  setInterval(() => run(job.name), job.everyMinutes * 60_000);
}
