import { NextResponse, type NextRequest } from "next/server";
import { apiContext } from "@/lib/api";
import { newToken } from "@/lib/auth/tokens";
import { env, isProduction } from "@/lib/env";
import { GmailError, gmailAuthUrl } from "@/lib/mail/gmail";
import { can } from "@/lib/permissions/authorize";
import { GMAIL_COOKIE, GMAIL_COOKIE_PATH } from "../cookie";

export const dynamic = "force-dynamic";

/** Admin → Email → Connect Gmail (D-087): remember this attempt in a cookie, then go to Google. */
export async function GET(request: NextRequest) {
  const ctx = await apiContext(request);
  if (!ctx) return NextResponse.redirect(new URL("/login?next=/admin/email", env().APP_URL));
  if (!can(ctx, "settings.manage")) return NextResponse.redirect(new URL("/admin/email", env().APP_URL));
  const state = newToken();
  const verifier = newToken();
  let url: string;
  try {
    url = gmailAuthUrl(state, verifier);
  } catch (e) {
    if (!(e instanceof GmailError)) throw e;
    return NextResponse.redirect(new URL("/admin/email?gmail=setup", env().APP_URL));
  }
  const res = NextResponse.redirect(url);
  res.headers.set("Cache-Control", "no-store");
  res.cookies.set(GMAIL_COOKIE, `${state}.${verifier}`, { httpOnly: true, sameSite: "lax", secure: isProduction(), path: GMAIL_COOKIE_PATH, maxAge: 600 });
  return res;
}
