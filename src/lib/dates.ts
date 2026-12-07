/**
 * Calendar dates ("2027-01-15") for leases, periods and due dates. Stored as
 * Postgres `date`, which Prisma returns as a Date at UTC midnight. All math
 * here is in UTC so a date never shifts by a day. "Today" is computed in the
 * company time zone (risk R-9).
 */
export type ISODate = string; // YYYY-MM-DD

const RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isISODate(s: string): s is ISODate {
  const m = RE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

function parts(s: ISODate): [number, number, number] {
  const m = RE.exec(s);
  if (!m) throw new Error(`Invalid date: ${s}`);
  return [+m[1], +m[2], +m[3]];
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");
export function ymd(y: number, m: number, d: number): ISODate {
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
}

/** Prisma @db.Date value → ISO date. */
export function fromDb(d: Date): ISODate;
export function fromDb(d: Date | null | undefined): ISODate | null;
export function fromDb(d: Date | null | undefined): ISODate | null {
  if (!d) return null;
  return ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** ISO date → value for a Prisma @db.Date column. */
export function toDb(s: ISODate): Date;
export function toDb(s: ISODate | null | undefined): Date | null;
export function toDb(s: ISODate | null | undefined): Date | null {
  if (!s) return null;
  const [y, m, d] = parts(s);
  return new Date(Date.UTC(y, m - 1, d));
}

export function daysInMonth(y: number, m: number) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function addDays(s: ISODate, n: number): ISODate {
  const [y, m, d] = parts(s);
  return fromDb(new Date(Date.UTC(y, m - 1, d + n)));
}

/** Add months without overflow (Jan 31 + 1 month = Feb 28/29). */
export function addMonths(s: ISODate, n: number): ISODate {
  const [y, m, d] = parts(s);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return ymd(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

export function startOfMonth(s: ISODate): ISODate {
  const [y, m] = parts(s);
  return ymd(y, m, 1);
}

export function endOfMonth(s: ISODate): ISODate {
  const [y, m] = parts(s);
  return ymd(y, m, daysInMonth(y, m));
}

/** Day d of the month containing s, clamped to the month length (due day 31 in February = 28/29). */
export function withDay(s: ISODate, d: number): ISODate {
  const [y, m] = parts(s);
  return ymd(y, m, Math.min(d, daysInMonth(y, m)));
}

export function dayOf(s: ISODate) {
  return parts(s)[2];
}

/** Inclusive day count from a to b. */
export function daysBetweenInclusive(a: ISODate, b: ISODate) {
  return Math.round((toDb(b).getTime() - toDb(a).getTime()) / 86_400_000) + 1;
}

export const minDate = (a: ISODate, b: ISODate) => (a < b ? a : b);
export const maxDate = (a: ISODate, b: ISODate) => (a > b ? a : b);

/** Today's date in a time zone (default: the company zone). */
export function todayIn(timeZone = "America/New_York", now = new Date()): ISODate {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  return f.format(now) as ISODate;
}

/** "01/15/2027" (D-024 date format). */
export function formatISODate(s: ISODate | null | undefined) {
  if (!s) return "—";
  const [y, m, d] = parts(s);
  return `${pad(m)}/${pad(d)}/${y}`;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MON = MONTHS.map((x) => x.slice(0, 3));

/** "January 2027". */
export function formatMonthYear(s: ISODate) {
  const [y, m] = parts(s);
  return `${MONTHS[m - 1]} ${y}`;
}

/** "Jan 15 – Jan 31, 2027" / "Dec 20, 2026 – Jan 2, 2027". */
export function formatRange(a: ISODate, b: ISODate) {
  const [ay, am, ad] = parts(a);
  const [by, bm, bd] = parts(b);
  if (ay === by) return `${MON[am - 1]} ${ad} – ${MON[bm - 1]} ${bd}, ${by}`;
  return `${MON[am - 1]} ${ad}, ${ay} – ${MON[bm - 1]} ${bd}, ${by}`;
}

export function ordinal(n: number) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
