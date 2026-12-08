import { NextResponse, type NextRequest } from "next/server";
import { contentSecurityPolicy } from "@/lib/security/csp";

/**
 * Gives every page request its own script nonce. Next.js reads it from the request's CSP header
 * and stamps it on its scripts, which is why pages are rendered per request (see app/layout.tsx).
 * Development builds need eval and HMR sockets, so the policy applies to production only.
 */
export function proxy(request: NextRequest) {
  if (process.env.NODE_ENV !== "production") return NextResponse.next();
  const nonce = btoa(crypto.randomUUID());
  const csp = contentSecurityPolicy(nonce);
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

// Everything that can be a document. The API proxy answers JSON, and the static and image
// routes serve assets. Prefetches are not excluded, so no document is ever served without it.
export const config = { matcher: ["/((?!api/|_next/static|_next/image).*)"] };
