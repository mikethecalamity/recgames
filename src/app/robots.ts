import type { MetadataRoute } from "next";
import { SITE } from "@/lib/seo";

/** Search engines can index public pages, but stay out of admin and account pages. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/admin", "/system", "/account", "/auth", "/*/admin", "/s/"] }],
    sitemap: `${SITE}/sitemap.xml`,
  };
}
