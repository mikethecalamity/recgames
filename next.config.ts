import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  // Which deploy this is, baked into both the pages and /api/version, so open pages
  // can tell when a newer version has gone live (see components/update-watcher)
  env: {
    NEXT_PUBLIC_BUILD_ID: process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_GIT_COMMIT_SHA || "dev",
  },
  // Lets phones and tablets on your home network use the dev server
  // (`npm run dev:lan`, then open http://<your computer's IP>:3000).
  // Private network ranges only; this has no effect in production.
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "172.*.*.*", "*.local"],
  partialPrefetching: true,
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
