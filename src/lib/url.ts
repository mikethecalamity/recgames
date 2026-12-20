/**
 * Cleans an optional link typed by an admin: blank → null, "sandbar.org" →
 * "https://sandbar.org". Returns an error for anything that isn't a web address.
 */
export function cleanUrl(input: unknown): { url: string | null } | { error: string } {
  const raw = String(input ?? "").trim();
  if (!raw) return { url: null };
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    if (!url.hostname.includes(".")) return { error: "That link doesn't look like a web address." };
    return { url: url.toString() };
  } catch {
    return { error: "That link doesn't look like a web address." };
  }
}

/** "https://www.sandbar.org/" → "sandbar.org" for display. */
export function displayUrl(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
}
