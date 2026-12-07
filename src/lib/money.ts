/** Money is integer cents, USD only (brief §6). */
const USD = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function formatCents(cents: number | null | undefined) {
  if (cents === null || cents === undefined) return "—";
  return USD.format(cents / 100);
}

/** Parse "1,250.50" / "$1250" / "1250.5" into cents. Returns null for invalid input. */
export function parseDollars(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  const s = String(input).replace(/[$,\s]/g, "");
  if (s === "") return null;
  if (!/^-?\d+(\.\d{0,2})?$/.test(s)) return null;
  const neg = s.startsWith("-");
  const [whole, frac = ""] = s.replace("-", "").split(".");
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) return null;
  return neg ? -cents : cents;
}

/** Cents → "1250.50" for form inputs. */
export function centsToInput(cents: number | null | undefined) {
  if (cents === null || cents === undefined) return "";
  return (cents / 100).toFixed(2);
}

/** Round half away from zero, for prorations. */
export function roundCents(x: number) {
  return Math.sign(x) * Math.round(Math.abs(x));
}
