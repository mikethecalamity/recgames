/** Why an account can't be deleted, or null when it can. */
export function deleteBlocker(
  account: { id: string; email: string },
  opts: {
    me: string;
    siteAdminEmails: Set<string>;
    /** league id → owner user ids */
    owners: Map<string, string[]>;
    leagueNames: Map<string, string>;
  },
): string | null {
  if (account.id === opts.me) return "This is your own account.";
  if (opts.siteAdminEmails.has(account.email.toLowerCase())) return "Remove them as a site admin first.";
  const only = [...opts.owners]
    .filter(([, ids]) => ids.length === 1 && ids[0] === account.id)
    .map(([l]) => opts.leagueNames.get(l) ?? "a league");
  if (only.length) return `Only owner of ${only.join(", ")}. Make someone else an owner (or delete the league) first.`;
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
