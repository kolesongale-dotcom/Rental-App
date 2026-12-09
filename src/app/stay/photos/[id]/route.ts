import { getStaffContext } from "@/lib/auth/session";
import { photoBytes } from "@/server/st/listings";

/** A unit photo (D-085). Public once the unit is on the booking site; staff can see drafts. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-z0-9]{10,40}$/i.test(id)) return new Response("Not found", { status: 404 });
  const ctx = await getStaffContext().catch(() => null);
  const p = await photoBytes(id, ctx);
  if (!p) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(p.bytes), {
    headers: {
      "Content-Type": p.mimeType,
      "Content-Length": String(p.bytes.byteLength),
      // A photo id never changes its bytes, so browsers can keep it.
      "Cache-Control": p.isPublic ? "public, max-age=86400, immutable" : "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
