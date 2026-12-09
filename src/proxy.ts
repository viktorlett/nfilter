import { NextResponse, type NextRequest } from "next/server";

// Optimistic check only: sends pages to /login when there is no session cookie at all. The real check
// (is the session valid, which workspace) happens in every API route (src/lib/api.ts).
export function proxy(request: NextRequest) {
  if (request.cookies.has("nf_session")) return NextResponse.next();
  const url = new URL("/login", request.url);
  const next = request.nextUrl.pathname + request.nextUrl.search;
  if (next !== "/") url.searchParams.set("next", next);
  return NextResponse.redirect(url);
}

export const config = {
  // Pages only: not the API (it answers 401 itself), the login page, or static assets.
  matcher: ["/((?!api/|login|_next/static|_next/image|favicon.ico).*)"],
};
