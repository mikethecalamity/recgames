/** The site's public address (search engines, link previews, texted links) */
export const SITE = (process.env.SITE_URL?.trim().replace(/\/+$/, "") || "https://recgames.app").replace(
  /^http:\/\/(?!localhost)/,
  "https://",
);

export const SITE_TAGLINE = "Schedules, standings and brackets for rec leagues";

export const SITE_DESCRIPTION =
  "Run your rec league's season: venues and weeks, schedules, scores, standings and playoff brackets. The sister app to RecDraft: draft the teams there, play the games here.";

/** A page's own description and canonical address */
export const pageMeta = (path: string, description: string) => ({
  description,
  alternates: { canonical: path },
  openGraph: { description, url: path },
});
