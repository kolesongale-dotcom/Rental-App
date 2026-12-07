import "server-only";
import { z } from "zod";
import { parseDollars } from "@/lib/money";
import { percentToBps } from "@/lib/stays/listing";

/** Shared input pieces for the short-term services (Openfront-style forms send strings). */

export const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => v || null);

export const reqText = (max: number, message: string) => z.string().trim().min(1, message).max(max);

/** Dollars typed by a person → cents; blank is 0 unless `required`. */
export const dollarsToCents = (opts: { required?: boolean; label?: string } = {}) =>
  z.union([z.string(), z.number()]).optional().nullable().transform((v, c) => {
    if (v == null || String(v).trim() === "") {
      if (opts.required) {
        c.addIssue({ code: "custom", message: `Enter ${opts.label ?? "an amount"}.` });
        return z.NEVER;
      }
      return 0;
    }
    const cents = parseDollars(v);
    if (cents === null || cents < 0) {
      c.addIssue({ code: "custom", message: "Enter an amount of $0 or more." });
      return z.NEVER;
    }
    return cents;
  });

export const wholeNumber = (min: number, max: number, label: string) =>
  z.coerce.number({ message: `Enter ${label}.` }).int(`Use a whole number for ${label}.`).min(min, `${label[0].toUpperCase()}${label.slice(1)} must be at least ${min}.`).max(max, `${label[0].toUpperCase()}${label.slice(1)} must be at most ${max}.`);

export const optWholeNumber = (min: number, max: number, label: string) =>
  z.union([z.string(), z.number()]).optional().nullable().transform((v, c) => {
    if (v == null || String(v).trim() === "") return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > max) {
      c.addIssue({ code: "custom", message: `Use a whole number from ${min} to ${max} for ${label}.` });
      return z.NEVER;
    }
    return n;
  });

/** "12.5" (percent) → 1250 bps within [min, max] bps. Blank → `blank`. */
export const percent = (minBps: number, maxBps: number, blank: number | null = 0) =>
  z.union([z.string(), z.number()]).optional().nullable().transform((v, c) => {
    const bps = percentToBps(v as string | null);
    if (bps === null) {
      if (v == null || String(v).trim() === "") return blank;
      c.addIssue({ code: "custom", message: "Enter a percentage, like 10 or 12.5." });
      return z.NEVER;
    }
    if (bps < minBps || bps > maxBps) {
      c.addIssue({ code: "custom", message: `Use a percentage from ${minBps / 100}% to ${maxBps / 100}%.` });
      return z.NEVER;
    }
    return bps;
  });

export const yesNo = z.union([z.boolean(), z.enum(["true", "false", "on", ""])]).optional().transform((v) => v === true || v === "true" || v === "on");

/** Lines of a textarea → trimmed, non-empty list. */
export const lines = (maxItems: number, maxLen: number) =>
  z.union([z.string(), z.array(z.string())]).optional().transform((v, c) => {
    const list = (Array.isArray(v) ? v : (v ?? "").split(/\r?\n/)).map((s) => s.trim()).filter(Boolean);
    if (list.length > maxItems) {
      c.addIssue({ code: "custom", message: `Keep it to ${maxItems} lines.` });
      return z.NEVER;
    }
    if (list.some((s) => s.length > maxLen)) {
      c.addIssue({ code: "custom", message: `Keep each line under ${maxLen} characters.` });
      return z.NEVER;
    }
    return [...new Set(list)];
  });

export const timeOfDay = z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 16:00.");

/** Postgres exclusion-constraint failure on calendar holds (no double bookings). */
export function isOverlapError(e: unknown): boolean {
  const text = e instanceof Error ? `${e.message} ${JSON.stringify(e)}` : String(e);
  return text.includes("calendar_block_no_overlap") || text.includes("23P01");
}

/** `?view=…&q=…&page=…` list params (Openfront ListSection). */
export function listParams<V extends string>(sp: Record<string, string | string[] | undefined>, views: readonly V[], fallback: V) {
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const view = (views as readonly string[]).includes(one("view")) ? (one("view") as V) : fallback;
  const page = Math.max(1, Number.parseInt(one("page"), 10) || 1);
  return { view, q: one("q").trim().slice(0, 100), page };
}

export const PAGE_SIZE = 25;

export function pageSlice<T>(rows: T[], page: number, size = PAGE_SIZE) {
  const pageCount = Math.max(1, Math.ceil(rows.length / size));
  const p = Math.min(page, pageCount);
  const start = rows.length ? (p - 1) * size + 1 : 0;
  const slice = rows.slice((p - 1) * size, p * size);
  return { rows: slice, page: p, pageCount, start, end: start ? start + slice.length - 1 : 0 };
}
