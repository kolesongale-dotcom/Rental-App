import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic gate only: sends visitors without a staff cookie to /login.
 * Real checks (session validity, permission, property access) run on the
 * server in every layout, page, action and route handler.
 */
const STAFF_PREFIXES = ["/lt", "/st", "/admin", "/me"];

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const isStaffPage = pathname === "/" || STAFF_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (isStaffPage && !request.cookies.has("rp_staff")) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
