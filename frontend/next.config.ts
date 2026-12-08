import type { NextConfig } from "next";

/**
 * PAYZEN renders almost entirely from client state (mock services + zustand),
 * so Cache Components / partial prefetching add no value and would force
 * Suspense boundaries around every time-dependent view. Same setup as the
 * other client-heavy projects (TRADE//X, DESIGNVERSE).
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  // Camera is allowed for the QR scanner on the Send screen.
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), browsing-topics=()" },
];

// Content-Security-Policy is per request (it carries a nonce): see src/proxy.ts.

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Container builds (Dockerfile) set NEXT_OUTPUT=standalone for a self-contained server.js.
  // Unset everywhere else, so `next start`, `next dev` and Vercel builds are unchanged.
  ...(process.env.NEXT_OUTPUT === "standalone" ? { output: "standalone" as const } : {}),
  images: {
    // Coin logos for the Markets catalogue come from the market-data provider's image CDN.
    remotePatterns: [
      { protocol: "https", hostname: "coin-images.coingecko.com", pathname: "/coins/images/**", search: "" },
      { protocol: "https", hostname: "assets.coingecko.com", pathname: "/coins/images/**", search: "" },
    ],
  },
  turbopack: {
    // The project lives inside the home folder, which has its own stray lockfile.
    root: process.cwd(),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  /**
   * Backend proxy: /api/v1/* → PAYZEN_API_ORIGIN (server-side env, e.g. http://127.0.0.1:4000).
   * Same-origin keeps the session cookie first-party and HttpOnly; the browser never talks to the
   * API host directly. Unset = demo mode, no proxy.
   */
  async rewrites() {
    const origin = process.env.PAYZEN_API_ORIGIN;
    if (!origin) return [];
    return [{ source: "/api/v1/:path*", destination: `${origin.replace(/\/$/, "")}/api/v1/:path*` }];
  },
};

export default nextConfig;
