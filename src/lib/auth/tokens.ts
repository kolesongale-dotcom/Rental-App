import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";

/** 256-bit URL-safe random token (cookie values, invite and reset links). */
export function newToken() {
  return randomBytes(32).toString("base64url");
}

/** Only this keyed hash is stored, so a DB leak does not leak live tokens. */
export function hashToken(token: string) {
  return createHmac("sha256", env().SESSION_SECRET).update(token).digest("hex");
}

export function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}
