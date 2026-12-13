import { NextResponse, type NextRequest } from "next/server";
import { REQUESTED_PATH_HEADER } from "@/lib/safe-redirect";

/**
 * Remembers which dashboard page was asked for. Layouts don't know their path, so `requireUser` reads it
 * from this header and a signed-out visit to /app/goal comes back to /app/goal after sign-in.
 * It only adds a header: sign-in itself is checked on the server by every page.
 */
export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.set(REQUESTED_PATH_HEADER, `${request.nextUrl.pathname}${request.nextUrl.search}`);
  return NextResponse.next({ request: { headers } });
}

export const config = { matcher: ["/app/:path*", "/welcome"] };
