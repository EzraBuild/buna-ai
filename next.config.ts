import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The dashboard is per-owner and fully dynamic, so Cache Components stay off.
  serverExternalPackages: ["@resvg/resvg-js", "sharp"],
  // Fonts for Satori are read from disk at runtime; ship them with every server function.
  outputFileTracingIncludes: { "/**": ["./assets/fonts/**/*"] },
  experimental: {
    // Menu photos are uploaded through a Server Action (Vercel's body limit is 4.5 MB).
    serverActions: { bodySizeLimit: "4mb" },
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
