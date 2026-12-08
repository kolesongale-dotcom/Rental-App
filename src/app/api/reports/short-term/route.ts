import type { NextRequest } from "next/server";
import { apiContext, apiError, unauthorized } from "@/lib/api";
import { stReport, stReportCsv } from "@/server/st/reports";

/** CSV download of the short-term report (same filters as /st/reports). */
export async function GET(request: NextRequest) {
  const ctx = await apiContext(request);
  if (!ctx) return unauthorized();
  try {
    const raw = Object.fromEntries(request.nextUrl.searchParams.entries());
    const r = await stReport(ctx, raw);
    return new Response(stReportCsv(r), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="short-term-${r.range.from}-to-${r.range.to}.csv"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    return apiError(e);
  }
}
