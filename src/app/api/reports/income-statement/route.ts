import type { NextRequest } from "next/server";
import { apiContext, apiError, unauthorized } from "@/lib/api";
import { incomeStatementData, incomeStatementXlsx } from "@/server/reports/income-statement";

/** 12-month income statement as an Excel workbook (?year=2026&property=…), in the owner's layout (D-070). */
export async function GET(request: NextRequest) {
  const ctx = await apiContext(request);
  if (!ctx) return unauthorized();
  try {
    const raw = Object.fromEntries(request.nextUrl.searchParams.entries());
    const d = await incomeStatementData(ctx, raw);
    const body = await incomeStatementXlsx(d);
    return new Response(new Uint8Array(body), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="Income Statement ${d.year}.xlsx"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    return apiError(e);
  }
}
