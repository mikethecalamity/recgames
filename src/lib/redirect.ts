/**
 * Where to send someone after a login link. Accepts a path ("/sandbar/admin") or a
 * full URL on this same site (Supabase passes {{ .RedirectTo }} as a full URL);
 * anything else falls back, so links can't redirect off-site.
 */
export function safeNext(next: string | null, origin: string, fallback = "/admin"): string {
  if (!next) return fallback;
  try {
    const url = new URL(next, origin);
    const path = `${url.pathname}${url.search}`;
    // "/.//evil.com" normalizes to "//evil.com", which a browser reads as another site
    return url.origin === origin && !/^\/[\/\\]/.test(path) ? path : fallback;
  } catch {
    return fallback;
  }
}
