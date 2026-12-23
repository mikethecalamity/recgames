/** An organization's social pages. Only the handle is kept; the site in front is always one of these. */
export type SocialKey = "facebook" | "instagram" | "tiktok";
export type Socials = Partial<Record<SocialKey, string | null>>;

export const SOCIALS: { key: SocialKey; label: string; base: string; handle: RegExp }[] = [
  // Pages without a handle too: groups/…, people/…/123, profile.php?id=123
  {
    key: "facebook",
    label: "Facebook",
    base: "https://www.facebook.com/",
    handle: /^(?=.{1,100}$)(profile\.php\?id=\d+|[A-Za-z0-9][A-Za-z0-9.-]*(\/[A-Za-z0-9_%-][A-Za-z0-9._%-]*){0,2})$/,
  },
  { key: "instagram", label: "Instagram", base: "https://www.instagram.com/", handle: /^[A-Za-z0-9._]{1,30}$/ },
  { key: "tiktok", label: "TikTok", base: "https://www.tiktok.com/@", handle: /^[A-Za-z0-9._]{1,24}$/ },
];

/** What an admin typed ("@sandbar", "sandbar", or the page's own address) as a handle; blank is none. */
export function parseSocials(get: (key: SocialKey) => unknown): { values: Record<SocialKey, string | null> } | { error: string } {
  const values = {} as Record<SocialKey, string | null>;
  for (const { key, label, handle } of SOCIALS) {
    let typed = String(get(key) ?? "").trim();
    const address = new RegExp(
      `^(?:https?://)?${key === "facebook" ? "(?:[a-z0-9-]+\\.)?(?:facebook|fb)" : `(?:(?:www|m)\\.)?${key}`}\\.com/(.*)$`,
      "i",
    ).exec(typed);
    if (address) {
      const id = key === "facebook" && /^profile\.php\?(?:.*&)?id=(\d+)/.exec(address[1]);
      typed = id ? `profile.php?id=${id[1]}` : address[1].replace(/[?#].*$/, "").replace(/\/+$/, "");
    }
    typed = typed.replace(/^@/, "");
    // An address that isn't a page there (a short link, another site, or no page at all)
    const site = /^(https?:|[a-z0-9.-]*\b(facebook|fb|instagram|tiktok)\.(com|me)(\/|$))/i.test(typed);
    if ((typed || address) && (site || !handle.test(typed)))
      return { error: `That doesn't look like a handle on ${label}. Try just the name, like sandbarsports.` };
    values[key] = typed || null;
  }
  return { values };
}
