import { NextResponse, type NextRequest } from "next/server";
import { apiContext } from "@/lib/api";
import { audit } from "@/lib/audit";
import { safeEqual } from "@/lib/auth/tokens";
import { env } from "@/lib/env";
import { GmailError, connectGmail } from "@/lib/mail/gmail";
import { can } from "@/lib/permissions/authorize";
import { GMAIL_COOKIE, GMAIL_COOKIE_PATH } from "../cookie";

export const dynamic = "force-dynamic";

/** Google sends the person back here. The page shows a fixed message for each outcome, never text from the link. */
export async function GET(request: NextRequest) {
  const done = (outcome: string) => {
    const res = NextResponse.redirect(new URL(`/admin/email?gmail=${outcome}`, env().APP_URL));
    res.headers.set("Cache-Control", "no-store");
    res.cookies.set(GMAIL_COOKIE, "", { path: GMAIL_COOKIE_PATH, maxAge: 0 });
    return res;
  };
  const ctx = await apiContext(request);
  if (!ctx) return NextResponse.redirect(new URL("/login?next=/admin/email", env().APP_URL));
  if (!can(ctx, "settings.manage")) return done("failed");
  const q = request.nextUrl.searchParams;
  const [state, verifier] = (request.cookies.get(GMAIL_COOKIE)?.value ?? "").split(".");
  // Only finish an attempt this browser started.
  if (!state || !verifier || !safeEqual(q.get("state") ?? "", state)) return done("expired");
  if (q.get("error")) return done(q.get("error") === "access_denied" ? "cancelled" : "failed");
  const code = q.get("code");
  if (!code) return done("failed");
  try {
    const address = await connectGmail(code, verifier, ctx);
    await audit({ action: "email.gmail_connect", actorId: ctx.userId, companyId: ctx.companyId, meta: { address } });
    return done("connected");
  } catch (e) {
    console.error("[gmail] connect failed:", e instanceof Error ? e.message : "unknown error");
    if (e instanceof GmailError && /permission to send/.test(e.message)) return done("permission");
    if (e instanceof GmailError && /client ID or secret/.test(e.message)) return done("client");
    return done("failed");
  }
}
