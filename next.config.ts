import type { NextConfig } from "next";
import { HTML_LIMITED_BOT_UA_RE } from "next/dist/shared/lib/router/utils/html-bots";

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
  // Apps that read only a page's head for a link preview: Next's list, plus GroupMe and anything else that says it's a bot
  htmlLimitedBots: new RegExp(`${HTML_LIMITED_BOT_UA_RE.source}|GroupMe|bot|preview`, "i"),
  // Personal score links: the token is in the address, so it must not be cached, indexed, sent as a referrer or logged
  async headers() {
    return [
      {
        source: "/s/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Cache-Control", value: "no-store" },
        ],
      },
    ];
  },
  logging: { incomingRequests: { ignore: [/^\/s\//] }, serverFunctions: false },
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
