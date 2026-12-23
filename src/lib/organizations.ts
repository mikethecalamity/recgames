import type { ContactRule } from "./types";

export const CONTACT_RULES: ContactRule[] = ["phone", "email", "both"];

export const isContactRule = (v: unknown): v is ContactRule => CONTACT_RULES.includes(v as ContactRule);

/** What a player must have on file under an organization's rule, or null when what they gave is enough. */
export function contactRuleError(rule: ContactRule, c: { email: string | null; phone: string | null }): string | null {
  const email = !!c.email;
  const phone = !!c.phone;
  if (rule === "email") return email ? null : "Enter their email.";
  if (rule === "phone") return phone ? null : "Enter their phone number.";
  return email && phone ? null : "Enter both their email and their phone number.";
}

/** The short flag beside a player on a roster, or null when the organization has what it asks for. */
export function contactNeed(rule: ContactRule, c: { email: string | null; phone: string | null }): string | null {
  if (!contactRuleError(rule, c)) return null;
  if (rule === "both" && !c.email && !c.phone) return "Needs email and phone";
  return rule === "email" || (rule === "both" && !c.email) ? "Needs an email" : "Needs a phone number";
}

/** An address something in the organization used to have (a row of old_addresses with the names of what it leads to). */
export interface OldAddress {
  slug: string;
  league_id: string;
  season_id: string | null;
  league: { name: string; is_main: boolean; had_org_address?: boolean } | null;
  season: { name: string } | null;
}

/**
 * The name of what an old address still leads to, when a season (or league) is about to take that address over.
 * Null when it was never used, or only by the same season or league.
 */
export function leadsTo(
  old: OldAddress[],
  slug: string,
  taker: { kind: "season"; id?: string; league: { id: string; is_main: boolean } } | { kind: "league"; id?: string },
): string | null {
  for (const o of old) {
    if (o.slug.toLowerCase() !== slug) continue;
    if (o.season_id) {
      const same =
        taker.kind === "season"
          ? o.league_id === taker.league.id && o.season_id !== taker.id
          : o.league?.is_main || o.league?.had_org_address;
      if (same && o.season) return o.season.name;
    } else if (o.league && (taker.kind === "league" ? o.league_id !== taker.id : taker.league.is_main && !o.league.is_main)) {
      return o.league.name;
    }
  }
  return null;
}

/** Admin address of a league (what /<league>/admin was). */
export const leagueAdminPath = (orgSlug: string, leagueSlug: string) => `/${orgSlug}/admin/leagues/${leagueSlug}`;

/**
 * Where an invite's `welcome` leads once the account is set up: "org" or "org/league", "admin" (approved to start an
 * organization) or "system" (site admins); neither of those can be an organization's address. Null: not one of these.
 */
export function welcomePath(welcome: unknown): string | null {
  if (welcome === "admin" || welcome === "system") return `/${welcome}`;
  const [, org, league] = (typeof welcome === "string" && /^([a-z0-9-]+)(?:\/([a-z0-9-]+))?$/.exec(welcome)) || [];
  return org ? (league ? leagueAdminPath(org, league) : `/${org}/admin`) : null;
}

/** Where a league's admin pages go back to: with one league, the organization's dashboard is its home. */
export const leagueHome = (org: { slug: string; name: string; multiple_leagues: boolean }, league: { slug: string; name: string }) =>
  org.multiple_leagues
    ? { href: leagueAdminPath(org.slug, league.slug), label: league.name }
    : { href: `/${org.slug}/admin`, label: org.name };
