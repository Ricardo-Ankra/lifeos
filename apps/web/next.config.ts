import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // e2e runs its own dev server with a separate build dir so it never clashes with a dev server already running.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  serverExternalPackages: ["@electric-sql/pglite"],
  // A shrunk photo is at most 1.5 MB; the default 1 MB Server Action body limit would refuse it.
  experimental: { serverActions: { bodySizeLimit: "2mb" } },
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
