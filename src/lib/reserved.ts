/**
 * Addresses that leagues and seasons can't use, because the site needs them.
 * League slugs sit at the top level (/sandbar), season slugs under a league (/sandbar/fall-2026).
 */

/** Top-level pages and names kept free for the future. */
export const RESERVED_LEAGUE_SLUGS = new Set([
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

/** Pages under a league that a season slug would collide with. */
export const RESERVED_SEASON_SLUGS = new Set(["admin", "brackets", "live", "new", "now", "schedule", "settings", "standings", "teams"]);
