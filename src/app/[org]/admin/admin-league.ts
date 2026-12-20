import { cache } from "react";
import { requireLeagueAdmin } from "@/lib/auth";
import { loadLeagueBySlugs } from "@/lib/org-load";

/** The league at /<org>/admin/leagues/<league>, once the signed-in user is confirmed as its admin. */
export const adminLeague = cache(async (orgSlug: string, leagueSlug: string) => {
  const { league } = await loadLeagueBySlugs(orgSlug, leagueSlug);
  return requireLeagueAdmin(league.id);
});
