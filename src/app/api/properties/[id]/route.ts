import type { NextRequest } from "next/server";
import { apiContext, apiError, json, sameOriginJson, unauthorized } from "@/lib/api";
import { getProperty, updateProperty } from "@/server/portfolio";

type Params = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  const ctx = await apiContext(request);
  if (!ctx) return unauthorized();
  try {
    const { id } = await params;
    const p = await getProperty(ctx, id);
    return json({
      data: {
        id: p.id,
        name: p.name,
        type: p.type,
        address1: p.address1,
        city: p.city,
        state: p.state,
        zip: p.zip,
        units: p.units.map((u) => ({ id: u.id, name: u.name, kind: u.kind, status: u.status })),
      },
    });
  } catch (e) {
    return apiError(e);
  }
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const blocked = sameOriginJson(request);
  if (blocked) return blocked;
  const ctx = await apiContext(request);
  if (!ctx) return unauthorized();
  try {
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    await updateProperty(ctx, id, body, request.headers.get("x-forwarded-for")?.split(",")[0]);
    return json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
