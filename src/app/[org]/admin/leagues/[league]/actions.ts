"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { logAdminAction } from "@/lib/activity";
import { isUuid } from "@/lib/accounts";
import { requireLeagueAdmin } from "@/lib/auth";
import { parsePlayoffs } from "@/lib/games/playoffs";
import { parsePrivacy } from "@/lib/privacy";
import { checkFormatChange } from "@/lib/format-change";
import { sportOf } from "@/lib/games/sports";
import { changedKeys, parseLeagueSettings } from "@/lib/league-settings";
import { leagueAdminPath } from "@/lib/organizations";
import { RESERVED_LEAGUE_SLUGS } from "@/lib/reserved";
import { text } from "@/lib/roster";
import { slugify } from "@/lib/slug";
import type { FormState } from "@/lib/types";
import { askBeforeReuse, MAX_ADDRESS } from "@/lib/web-address";

// Every action re-checks that the caller admins this league; row-level security enforces the same thing again in the database.

/** The lock button: a private league is hidden from everyone but its admins. */
export async function setLeaguePrivate(leagueId: string, isPrivate: boolean): Promise<{ error?: string }> {
  const { league, supabase, user } = await requireLeagueAdmin(leagueId);
  if (typeof isPrivate !== "boolean") return { error: "Couldn't save that." };
  const { error } = await supabase.from("leagues").update({ is_private: isPrivate }).eq("id", league.id);
  if (error) return { error: "Couldn't save that." };
  refresh();
  await logAdminAction(league, user, "league_visibility", { detail: { is_private: isPrivate } });
  return {};
}

/** Changes a league's web address (not the main league's, which is the organization's); the old one keeps leading here. Field: slug. */
export async function saveLeagueAddress(leagueId: string, _: FormState, fd: FormData): Promise<FormState> {
  const { league, org, supabase, user } = await requireLeagueAdmin(leagueId);
  const slug = slugify(text(fd, "slug"));
  if (!slug) return { error: "Use letters or numbers in the address." };
  if (slug.length > MAX_ADDRESS) return { error: "That address is too long." };
  if (RESERVED_LEAGUE_SLUGS.has(slug)) return { error: `"${slug}" is kept for the site. Pick another address.` };
  const ask = await askBeforeReuse(supabase, org.id, slug, { kind: "league", id: league.id }, fd);
  if (ask) return ask;
  const { error } = await supabase.rpc("set_league_address", { p_league: league.id, p_slug: slug });
  if (error)
    return { error: error.code === "23505" ? `"${slug}" is taken, or a season or old link uses it.` : "Couldn't change the address." };
  await logAdminAction(league, user, "league_address_changed", { detail: { slug } });
  redirect(`${leagueAdminPath(org.slug, slug)}/settings`);
}

export async function saveLeagueSettings(leagueId: string, _: FormState, formData: FormData): Promise<FormState> {
  const { league, supabase, user } = await requireLeagueAdmin(leagueId);
  const parsed = parseLeagueSettings(formData, sportOf(league.sport).key);
  if ("error" in parsed) return { error: parsed.error };

  // The seasons that follow it: their games change with it
  const { data: events, error: eventsError } = await supabase
    .from("events")
    .select("id, set_format, sets_per_match, seasons!inner(archived_at)")
    .eq("league_id", league.id)
    .is("seasons.archived_at", null)
    .returns<{ id: string; set_format: "fixed" | "best_of" | null; sets_per_match: number | null }[]>();
  if (eventsError) return { error: "Couldn't save settings." };
  const stop = await checkFormatChange(
    supabase,
    events.map((e) => ({ id: e.id, from: e, to: e })),
    { from: league, to: parsed.settings },
    sportOf(league.sport).set.toLowerCase(),
    formData.get("confirmed"),
  );
  if (stop?.error && parsed.settings.sport !== league.sport)
    return { ...stop, error: "Games already have scores, so the sport can't change." };
  if (stop) return stop;
  const { error } = await supabase.from("leagues").update(parsed.settings).eq("id", league.id);
  if (error?.code === "PGRST204") return { error: "Almost ready: try again in a minute." };
  if (error?.code === "22023") return { error: error.message, undo: true };
  if (error) return { error: "Couldn't save settings." };

  refresh();
  await logAdminAction(league, user, "league_settings_saved", { detail: { changed: changedKeys(league, parsed.settings) } });
  return { message: "Saved." };
}

/** The league's Privacy card: each setting follows the organization or is set here. */
export async function saveLeaguePrivacy(leagueId: string, _: FormState, formData: FormData): Promise<FormState> {
  const { league, supabase, user } = await requireLeagueAdmin(leagueId);
  const values = parsePrivacy(formData, "league");
  if (!values) return { error: "Couldn't save that." };
  const { error } = await supabase.from("leagues").update(values).eq("id", league.id);
  if (error?.code === "PGRST204") return { error: "Almost ready: try again in a minute." };
  if (error) return { error: "Couldn't save settings." };
  refresh();
  await logAdminAction(league, user, "league_settings_saved", { detail: { changed: changedKeys(league, values) } });
  return { message: "Saved." };
}

/** The league's default venues (new seasons start from them), in order. They must belong to the league's organization. */
export async function setLeagueVenues(leagueId: string, venueIds: string[]): Promise<{ error?: string }> {
  const { league, supabase, user } = await requireLeagueAdmin(leagueId);
  if (!Array.isArray(venueIds) || !venueIds.every(isUuid) || new Set(venueIds).size !== venueIds.length)
    return { error: "Couldn't save that." };
  const { error } = await supabase.rpc("set_league_venues", { p_league: league.id, p_venues: venueIds });
  if (error) return { error: error.code === "22023" ? error.message : "Couldn't save the venues." };
  refresh();
  await logAdminAction(league, user, "league_venues_saved", { detail: { venues: venueIds.length } });
  return {};
}

/** The league's default playoffs (new seasons start from them). A template can't name teams, so team picks are refused. */
export async function savePlayoffs(leagueId: string, config: unknown): Promise<{ error?: string }> {
  const { league, supabase, user } = await requireLeagueAdmin(leagueId);
  let parsed;
  try {
    parsed = parsePlayoffs(config);
  } catch (e) {
    return { error: (e as Error).message };
  }
  if (parsed.some((b) => b.seeds.some((s) => s.kind === "team")))
    return { error: "A league's playoffs can't name teams. Pick seeds instead." };
  const { error } = await supabase.from("leagues").update({ playoffs: parsed }).eq("id", league.id);
  if (error) return { error: "Couldn't save the playoffs." };
  refresh();
  await logAdminAction(league, user, "league_playoffs_saved", { detail: { brackets: parsed.length } });
  return {};
}
