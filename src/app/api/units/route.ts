import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiContext, apiError, json, unauthorized } from "@/lib/api";
import { listUnits } from "@/server/portfolio";

const query = z.object({
  propertyId: z.string().max(50).optional(),
  kind: z.enum(["long_term", "short_term", "both"]).optional(),
});

/** GET /api/units?propertyId=&kind=: only units in the caller's properties. */
export async function GET(request: NextRequest) {
  const ctx = await apiContext(request);
  if (!ctx) return unauthorized();
  try {
    const q = query.parse(Object.fromEntries(request.nextUrl.searchParams));
    const rows = await listUnits(ctx, q);
    return json({
      data: rows.map((u) => ({ id: u.id, name: u.name, kind: u.kind, status: u.status, propertyId: u.propertyId, property: u.property.name })),
    });
  } catch (e) {
    return apiError(e);
  }
}
