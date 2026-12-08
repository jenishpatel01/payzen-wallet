/**
 * Content-Security-Policy for production builds. The web wallet keeps an encrypted key vault in
 * this origin, so the policy focuses on containment: no third-party or injected scripts, no
 * plugins, no framing, and connect-src 'self' so injected code can't post data elsewhere.
 *
 * Scripts need the per-request nonce (set by src/proxy.ts); there is no 'unsafe-inline' for them,
 * so injected markup can't execute. 'strict-dynamic' lets the nonced Next.js loader pull in its
 * own chunks. Styles keep 'unsafe-inline': the animation library writes style attributes, which
 * nonces can't cover. Images from the market-data provider are proxied through /_next/image.
 */
export function contentSecurityPolicy(nonce: string): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "media-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "worker-src 'self' blob:",
  ].join("; ");
}
