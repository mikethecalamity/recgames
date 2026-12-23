const bare = (origin: string) => origin.replace("://www.", "://");

/**
 * Where to send someone after a login link. Accepts a path ("/sandbar/admin") or a
 * full URL on this same site (Supabase passes {{ .RedirectTo }} as a full URL);
 * anything else falls back, so links can't redirect off-site. With or without www is the same site:
 * emails link to recgames.app, which forwards to www.recgames.app.
 */
export function safeNext(next: string | null, origin: string, fallback = "/admin"): string {
  if (!next) return fallback;
  try {
    const url = new URL(next, origin);
    const path = `${url.pathname}${url.search}`;
    // Only a path: "/.//evil.com" normalizes to "//evil.com", which a browser reads as another site
    return bare(url.origin) === bare(origin) && /^\/(?![\/\\])/.test(path) ? path : fallback;
  } catch {
    return fallback;
  }
}
