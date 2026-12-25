import type { NextConfig } from "next";

const api = process.env.ODYSSEY_API_URL ?? "http://127.0.0.1:8000";
// On Vercel, vercel.json sends /api to the engine, and strangers use the application: each browser gets its own workspace.
const vercel = !!process.env.VERCEL;

const dev = process.env.NODE_ENV === "development";
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self' blob: data:${dev ? " ws: wss:" : ""}`,
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

/** Addresses from before the five places. Stored activity and old bookmarks still use them; query strings are kept. */
const MOVED: [from: string, to: string][] = [
  ["/mission", "/flight"],
  ["/orbital", "/analysis/orbital-mechanics"],
  ["/rendezvous", "/analysis/relative-motion"],
  ["/navigation", "/analysis/navigation"],
  ["/docking", "/analysis/docking"],
  ["/scenarios", "/lab/scenarios"],
  ["/results", "/lab/results"],
  ["/results/:id", "/lab/results/:id"],
  ["/reports", "/lab/reports"],
  ["/library", "/lab/library"],
  ["/learn", "/lab/learn"],
  ["/learn/:slug", "/lab/learn/:slug"],
];

const config: NextConfig = {
  // The browser tests build into their own folder, so they never replace a build that is in use.
  distDir: process.env.ODYSSEY_DIST_DIR ?? ".next",
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: false,
  agentRules: false,
  // The browser talks to one origin. The API address is only known to the server. Next.js writes it into the build,
  // so ODYSSEY_API_URL has to be set for `next build`, not only for `next start`.
  rewrites: async () => (vercel ? [] : [{ source: "/api/:path*", destination: `${api}/api/:path*` }]),
  redirects: async () => [
    { source: "/guidance", has: [{ type: "query", key: "experiment" }], destination: "/lab/experiments", permanent: false },
    { source: "/guidance", destination: "/analysis/guidance", permanent: false },
    ...MOVED.map(([source, destination]) => ({ source, destination, permanent: false })),
  ],
  env: vercel ? { NEXT_PUBLIC_ODYSSEY_SHARED: "1" } : {},
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: csp },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    },
    { source: "/textures/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=2592000" }] },
  ],
};

export default config;
