/** Why an account can't be deleted. `fix`: the Admins pages where someone else can be made an owner */
export type DeleteBlocker = { text: string; fix: { name: string; href: string }[] };

/** An organization or league as a blocker names it, with its Admins page. */
export const orgPlace = (o: { name: string; slug: string }) => ({ name: o.name, href: `/${o.slug}/admin/admins` });
export const leaguePlace = (l: { name: string; slug: string; org: { slug: string } }) => ({
  name: `${l.name} (league)`,
  href: `/${l.org.slug}/admin/leagues/${l.slug}/admins`,
});

/** Why an account can't be deleted, or null when it can. */
export function deleteBlocker(
  account: { id: string; email: string },
  opts: {
    me: string;
    siteAdminEmails: Set<string>;
    /** Organization or league id → owner user ids */
    owners: Map<string, string[]>;
    places: Map<string, { name: string; href: string }>;
  },
): DeleteBlocker | null {
  if (account.id === opts.me) return { text: "This is your own account.", fix: [] };
  if (opts.siteAdminEmails.has(account.email.toLowerCase())) return { text: "Remove them as a site admin first.", fix: [] };
  const only = [...opts.owners]
    .filter(([, ids]) => ids.length === 1 && ids[0] === account.id)
    .flatMap(([id]) => opts.places.get(id) ?? { name: "something that just changed (reload)", href: "/system" });
  if (only.length) return { text: `Only owner of ${only.map((p) => p.name).join(", ")}. Make someone else an owner first.`, fix: only };
  return null;
}

/** Leagues where this account is the only owner (it can't be deleted until someone else is one). */
export function soleOwnerOf(userId: string, owners: { league_id: string; user_id: string }[]): string[] {
  const byLeague = new Map<string, string[]>();
  for (const o of owners) byLeague.set(o.league_id, [...(byLeague.get(o.league_id) ?? []), o.user_id]);
  return [...byLeague].filter(([, ids]) => ids.length === 1 && ids[0] === userId).map(([id]) => id);
}

/** "Type your name exactly": spaces at the ends don't count, everything else does. */
export function typedNameMatches(typed: string, expected: string): boolean {
  return typed.trim() === expected.trim() && expected.trim() !== "";
}

/** A UUID, for ids that come from the browser. */
export const isUuid = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** A plausible email address (lowercased, trimmed), or null. */
export function cleanEmail(v: unknown): string | null {
  const e = String(v ?? "")
    .trim()
    .toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 254 ? e : null;
}
