import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";
import { STAFF_COOKIE, contextFromToken } from "@/lib/auth/session";
import { ForbiddenError, NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { fieldErrors } from "@/server/validation";

/** Resolve the staff session from the request cookie (no next/headers, so handlers are testable). */
export async function apiContext(request: NextRequest): Promise<StaffContext | null> {
  return contextFromToken(request.cookies.get(STAFF_COOKIE)?.value);
}

/**
 * CSRF guard for cookie-authenticated mutating handlers (server actions have
 * Next's built-in check). Requires JSON and a same-origin Origin header.
 */
export function sameOriginJson(request: NextRequest): NextResponse | null {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host) return json({ error: "Missing origin." }, 403);
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return json({ error: "Bad origin." }, 403);
  }
  if (originHost !== host) return json({ error: "Cross-site request blocked." }, 403);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return json({ error: "Use application/json." }, 415);
  }
  return null;
}

export function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export function apiError(e: unknown) {
  if (e instanceof NotFoundError) return json({ error: "Not found." }, 404);
  if (e instanceof ForbiddenError) return json({ error: e.message }, 403);
  if (e instanceof ZodError) return json({ error: "Invalid input.", fields: fieldErrors(e) }, 422);
  console.error(e);
  return json({ error: "Server error." }, 500);
}

export const unauthorized = () => json({ error: "Not signed in." }, 401);
