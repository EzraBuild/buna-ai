import type { NextConfig } from "next";
import { securityHeaders } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  // The dashboard is per-owner and fully dynamic, so Cache Components stay off.
  serverExternalPackages: ["@resvg/resvg-js", "sharp"],
  // Fonts for Satori are read from disk at runtime; ship them with every server function.
  outputFileTracingIncludes: { "/**": ["./assets/fonts/**/*"] },
  experimental: {
    // Menu photos are uploaded through a Server Action (Vercel's body limit is 4.5 MB).
    serverActions: { bodySizeLimit: "4mb" },
  },
  poweredByHeader: false,
  // After a move to a custom domain (APP_URL), people who open an old address (REDIRECT_HOSTS,
  // e.g. buna-ai.vercel.app) land on the new one. /api keeps answering on every host, so the
  // Telegram webhook, the scheduler and health checks never break during the move.
  async redirects() {
    const target = process.env.APP_URL?.replace(/\/$/, "");
    const hosts = (process.env.REDIRECT_HOSTS ?? "")
      .split(",")
      .map((h) => h.trim())
      .filter(Boolean);
    if (!target) return [];
    return hosts
      .filter((host) => !target.includes(host))
      .map((host) => ({ source: "/:path((?!api/).*)", has: [{ type: "host" as const, value: host }], destination: `${target}/:path`, permanent: false }));
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders(process.env.NODE_ENV !== "production") }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
