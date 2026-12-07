import "server-only";
import { headers } from "next/headers";

/** Best-effort client IP and user agent for audit and rate limiting. */
export async function requestMeta() {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for");
  const ip = (forwarded?.split(",")[0] ?? h.get("x-real-ip") ?? "").trim() || "unknown";
  return { ip, userAgent: h.get("user-agent")?.slice(0, 255) ?? null };
}
