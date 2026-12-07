import type { NextRequest } from "next/server";
import { json } from "@/lib/api";
import { TENANT_COOKIE, tenantContextFromToken } from "@/lib/auth/tenant-session";
import { NotFoundError } from "@/lib/permissions/context";
import { portalFile } from "@/server/portal/data";

/**
 * Tenant file download. Only documents shared with this tenant (or files
 * they sent) open; everything else is 404, so file ids don't leak.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const t = await tenantContextFromToken(request.cookies.get(TENANT_COOKIE)?.value);
  if (!t) return json({ error: "Not signed in." }, 401);
  try {
    const { id } = await params;
    const f = await portalFile(t, id);
    const inline = request.nextUrl.searchParams.get("download") !== "1" && (f.mimeType === "application/pdf" || f.mimeType.startsWith("image/"));
    return new Response(Buffer.from(f.bytes), {
      headers: {
        "Content-Type": f.mimeType,
        "Content-Length": String(f.bytes.byteLength),
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${f.name.replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(f.name)}`,
        "Cache-Control": "private, no-store",
        "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    if (e instanceof NotFoundError) return json({ error: "Not found." }, 404);
    throw e;
  }
}
