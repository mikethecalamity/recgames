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

/**
 * /<org>/<x> is the main league's season x or the league x, so under one organization a main league season
 * can't take another league's address (and a new league can't take a main league season's). Returns what's wrong, or null.
 */
export function addressClash(
  kind: "season" | "league",
  slug: string,
  taken: { otherLeagueSlugs: string[]; mainSeasonSlugs: string[] },
): string | null {
  if (kind === "season" && taken.otherLeagueSlugs.includes(slug)) return `Another league in this organization already uses "${slug}".`;
  if (kind === "league" && taken.mainSeasonSlugs.includes(slug)) return `A season of the main league already uses "${slug}".`;
  return null;
}

/** An address something in the organization used to have (a row of old_addresses with the names of what it leads to). */
export interface OldAddress {
  slug: string;
  league_id: string;
  season_id: string | null;
  league: { name: string; is_main: boolean } | null;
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
      const same = taker.kind === "season" ? o.league_id === taker.league.id && o.season_id !== taker.id : o.league?.is_main;
      if (same && o.season) return o.season.name;
    } else if (o.league && (taker.kind === "league" ? o.league_id !== taker.id : taker.league.is_main && !o.league.is_main)) {
      return o.league.name;
    }
  }
  return null;
}

/** Admin address of a league (what /<league>/admin was). */
export const leagueAdminPath = (orgSlug: string, leagueSlug: string) => `/${orgSlug}/admin/leagues/${leagueSlug}`;

/** Where a league's admin pages go back to: with one league, the organization's dashboard is its home. */
export const leagueHome = (org: { slug: string; name: string; multiple_leagues: boolean }, league: { slug: string; name: string }) =>
  org.multiple_leagues
    ? { href: leagueAdminPath(org.slug, league.slug), label: league.name }
    : { href: `/${org.slug}/admin`, label: org.name };
