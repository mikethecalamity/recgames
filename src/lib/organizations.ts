import type { ContactRule } from "./types";

export const CONTACT_RULES: ContactRule[] = ["either", "email", "phone", "both"];

export const isContactRule = (v: unknown): v is ContactRule => CONTACT_RULES.includes(v as ContactRule);

/** What a player must have on file under an organization's rule, or null when what they gave is enough. */
export function contactRuleError(rule: ContactRule, c: { email: string | null; phone: string | null }): string | null {
  const email = !!c.email;
  const phone = !!c.phone;
  if (rule === "email") return email ? null : "Enter their email.";
  if (rule === "phone") return phone ? null : "Enter their phone number.";
  if (rule === "both") return email && phone ? null : "Enter both their email and their phone number.";
  return email || phone ? null : "Enter their phone number or their email.";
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

/** Admin address of a league (what /<league>/admin was). */
export const leagueAdminPath = (orgSlug: string, leagueSlug: string) => `/${orgSlug}/admin/leagues/${leagueSlug}`;
