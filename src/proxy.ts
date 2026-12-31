import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic gate only: shows visitors without a staff cookie the welcome page
 * at "/" (D-090) and sends them to /login from staff pages, and sends
 * portal visitors without a tenant cookie to /portal/login.
 * Real checks (session validity, permission, property access) run on the
 * server in every layout, page, action and route handler.
 */
const STAFF_PREFIXES = ["/lt", "/st", "/admin", "/me"];
// Tenant portal pages that work signed out; /portal/files answers 401 itself.
const PORTAL_PUBLIC = ["/portal/login", "/portal/forgot", "/portal/accept/", "/portal/reset/", "/portal/files/"];

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const isStaffPage = pathname === "/" || STAFF_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const isPortalPage = (pathname === "/portal" || pathname.startsWith("/portal/")) && !PORTAL_PUBLIC.some((p) => pathname === p || pathname.startsWith(p));
  if (isPortalPage && !request.cookies.has("rp_tenant")) {
    const url = request.nextUrl.clone();
    url.pathname = "/portal/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  if (isStaffPage && !request.cookies.has("rp_staff")) {
    const url = request.nextUrl.clone();
    if (pathname === "/") {
      url.pathname = "/welcome";
      return NextResponse.rewrite(url);
    }
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
