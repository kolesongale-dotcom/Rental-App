import type { NextRequest } from "next/server";
import { apiContext, apiError, json, unauthorized } from "@/lib/api";
import { listProperties } from "@/server/portfolio";

/** GET /api/properties: the caller's accessible properties only. */
export async function GET(request: NextRequest) {
  const ctx = await apiContext(request);
  if (!ctx) return unauthorized();
  try {
    const search = request.nextUrl.searchParams.get("search")?.slice(0, 100) ?? undefined;
    const rows = await listProperties(ctx, { search });
    return json({
      data: rows.map((p) => ({ id: p.id, name: p.name, city: p.city, state: p.state, units: p._count.units })),
    });
  } catch (e) {
    return apiError(e);
  }
}
