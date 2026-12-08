import { tripAgreementFile } from "@/server/st/stay-ops";

/** The guest's agreement file (D-072). The trip link is the key; 404 for anything else. */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const f = await tripAgreementFile(token).catch(() => null);
  if (!f) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  const inline = f.mimeType === "application/pdf";
  return new Response(Buffer.from(f.bytes), {
    headers: {
      "Content-Type": f.mimeType,
      "Content-Length": String(f.bytes.byteLength),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${f.name.replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": "sandbox; default-src 'none'",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}
