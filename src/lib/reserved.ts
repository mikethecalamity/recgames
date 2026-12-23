/**
 * Addresses that leagues and seasons can't use, because the site needs them.
 * Organization slugs sit at the top level (/sandbar). Under one, /<org>/<x> is the main league's season x or the
 * league x, so those two share reserved words and can't clash with each other (see organizations.ts).
 */

/** Top-level pages and names kept free for the future. */
export const RESERVED_ORG_SLUGS = new Set([
  // Pages that exist or are planned
  "about",
  "account",
  "admin",
  "api",
  "auth",
  "brackets",
  "contact",
  "help",
  "live",
  "privacy",
  "request-access",
  "s", // personal score links (/s/<token>)
  "schedule",
  "sms", // how text messages work (for carriers and players)
  "standings",
  "system",
  "terms",
  // Kept for later
  "app",
  "billing",
  "blog",
  "dashboard",
  "docs",
  "faq",
  "features",
  "go",
  "home",
  "join",
  "league",
  "leagues",
  "login",
  "logout",
  "news",
  "pricing",
  "register",
  "reset",
  "season",
  "seasons",
  "settings",
  "signin",
  "signout",
  "signup",
  "status",
  "support",
  "www",
  // Files browsers and crawlers ask for
  "favicon.ico",
  "robots.txt",
  "sitemap.xml",
  "manifest.json",
  "_next",
]);

/** Pages under an organization that a season slug (of the main league) or a league slug would collide with. */
export const RESERVED_SEASON_SLUGS = new Set([
  "admin",
  "brackets",
  "games",
  "import",
  "live",
  "new",
  "now",
  "pages",
  "schedule",
  "settings",
  "standings",
  "teams",
]);
export const RESERVED_LEAGUE_SLUGS = RESERVED_SEASON_SLUGS;
