import type { NextRequest } from "next/server";
import { apiContext, apiError, unauthorized } from "@/lib/api";
import { financialReport, reportCsv } from "@/server/lt/dashboard";

/** CSV download of the income and expenses report (same filters as /lt/reports). */
export async function GET(request: NextRequest) {
  const ctx = await apiContext(request);
  if (!ctx) return unauthorized();
  try {
    const raw = Object.fromEntries(request.nextUrl.searchParams.entries());
    const r = await financialReport(ctx, raw);
    return new Response(reportCsv(r), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="income-expenses-${r.range.from}-to-${r.range.to}.csv"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    return apiError(e);
  }
}
