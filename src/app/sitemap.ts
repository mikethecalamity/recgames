import type { MetadataRoute } from "next";
import { SITE } from "@/lib/seo";

/** RecGames's own public pages. (League pages aren't listed; search engines can still find public ones by links.) */
export default function sitemap(): MetadataRoute.Sitemap {
  const page = (path: string, priority: number, changeFrequency: "weekly" | "monthly" | "yearly" = "monthly") => ({
    url: `${SITE}${path}`,
    changeFrequency,
    priority,
  });
  return [
    page("", 1, "weekly"),
    page("/request-access", 0.6),
    page("/help", 0.6),
    page("/help/admin", 0.6),
    page("/help/custom-pages", 0.6),
    page("/contact", 0.5),
    page("/sms", 0.3, "yearly"),
    page("/privacy", 0.3, "yearly"),
    page("/terms", 0.3, "yearly"),
  ];
}
