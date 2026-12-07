import type { NextRequest } from "next/server";
import { apiContext, apiError, unauthorized } from "@/lib/api";
import { fileForStaff } from "@/server/lt/documents";

/**
 * Access-checked file download. Files are never public: the caller must be
 * able to see a live document that holds the file (404 otherwise, so file
 * ids don't leak). PDFs and images open in the browser unless ?download=1.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await apiContext(request);
  if (!ctx) return unauthorized();
  try {
    const { id } = await params;
    const f = await fileForStaff(ctx, id);
    const inline = request.nextUrl.searchParams.get("download") !== "1" && (f.mimeType === "application/pdf" || f.mimeType.startsWith("image/"));
    const encoded = encodeURIComponent(f.name);
    return new Response(Buffer.from(f.bytes), {
      headers: {
        "Content-Type": f.mimeType,
        "Content-Length": String(f.bytes.byteLength),
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${f.name.replace(/"/g, "")}"; filename*=UTF-8''${encoded}`,
        "Cache-Control": "private, no-store",
        "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    return apiError(e);
  }
}
