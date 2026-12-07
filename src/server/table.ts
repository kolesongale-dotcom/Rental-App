import { z } from "zod";

/** Shared list params (OpenKOS useTable: sort "col" / "-col", search, per_page 10|15|25|50, page). */
export const PER_PAGE_OPTIONS = [10, 15, 25, 50] as const;

/** `defaultSort` may start with "-" for descending (e.g. "-received"). */
export function tableParams<S extends string>(sortable: readonly S[], defaultSort: S | `-${S}`) {
  const fallback = { col: defaultSort.replace(/^-/, "") as S, desc: defaultSort.startsWith("-"), raw: defaultSort as string };
  return z.object({
    search: z.string().trim().max(100).catch(""),
    sort: z
      .string()
      .catch(defaultSort)
      .transform((v) => {
        const desc = v.startsWith("-");
        const col = (desc ? v.slice(1) : v) as S;
        return sortable.includes(col) ? { col, desc, raw: v } : fallback;
      }),
    per_page: z.coerce
      .number()
      .int()
      .catch(15)
      .transform((n) => ((PER_PAGE_OPTIONS as readonly number[]).includes(n) ? n : 15)),
    page: z.coerce.number().int().min(1).catch(1),
  });
}

export type Paginated<T> = {
  data: T[];
  total: number;
  page: number;
  perPage: number;
  lastPage: number;
  from: number;
  to: number;
};

export function paginate<T>(data: T[], total: number, page: number, perPage: number): Paginated<T> {
  const lastPage = Math.max(1, Math.ceil(total / perPage));
  const from = total === 0 ? 0 : (page - 1) * perPage + 1;
  const to = data.length === 0 ? from : Math.min(total, from + data.length - 1);
  return { data, total, page, perPage, lastPage, from, to };
}

/** Read a Next.js searchParams record into plain strings. */
export function flatParams(sp: Record<string, string | string[] | undefined>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(sp).map(([k, v]) => [k, Array.isArray(v) ? v[0] ?? "" : v ?? ""]),
  );
}
