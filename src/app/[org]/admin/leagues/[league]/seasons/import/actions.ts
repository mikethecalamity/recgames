"use server";

import { redirect } from "next/navigation";
import { requireLeagueAdmin } from "@/lib/auth";
import { sportOf } from "@/lib/games/sports";
import type { Tiebreaker } from "@/lib/games/standings";
import { leadsTo, leagueAdminPath } from "@/lib/organizations";
import type { KnownPlayer } from "@/lib/player-match";
import { RESERVED_SEASON_SLUGS } from "@/lib/reserved";
import { importView, type ImportView } from "@/lib/season-import-preview";
import { importPayload, planImport, type Answers, type KnownVenue, type Plan } from "@/lib/season-import";
import { isSiteAdmin } from "@/lib/site-admin";
import { seasonSource } from "@/lib/season-source";
import { slugify } from "@/lib/slug";
import { oldAddresses } from "@/lib/web-address";

const MAX_BYTES = 250_000; // two files plus the answers stay under a server action's 1 MB

export interface Files {
  schedule: string;
  teams: string;
}

export interface Preview extends Omit<Plan, "games" | "nights" | "slots" | "venues" | "courts" | "playoffs"> {
  playoffs: Omit<Plan["playoffs"], "save">;
  /** Why it can't be saved by this admin, if it can't */
  blocked: string | null;
  /** Addresses this season can't have */
  takenSlugs: string[];
  /** Addresses used before, and what old links to them still open */
  oldSlugs: { slug: string; name: string }[];
  counts: { games: number; results: number; playoffResults: number; players: number; newPlayers: number; nights: number };
  times: string[];
  placeNames: string[];
  /** The schedule, brackets and flags for the review step; null until it can be reviewed */
  view: ImportView | null;
}

type Admin = Awaited<ReturnType<typeof requireLeagueAdmin>>;

/** Every player in the organization, a page at a time (one read returns 1,000 at most). Null if any page fails. */
async function allPlayers({ supabase, org }: Admin): Promise<KnownPlayer[] | null> {
  const out: KnownPlayer[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("players")
      .select("id, slug, first_name, last_name")
      .eq("org_id", org.id)
      .order("id")
      .range(from, from + 999)
      .returns<KnownPlayer[]>();
    if (error) return null;
    out.push(...data);
    if (data.length < 1000) return out;
  }
}

/** Today's date in the league's time zone (UTC if it isn't one the server knows). */
function todayIn(timeZone: string): string {
  const format = (tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
  try {
    return format(timeZone);
  } catch {
    return format("UTC");
  }
}

/** Reads the files against what the organization already has. Used by both the preview and the save. */
async function read(admin: Admin, files: Files, answers: Answers) {
  const { league, org, supabase, user } = admin;
  if (typeof files?.schedule !== "string" || typeof files.teams !== "string" || !answers || typeof answers !== "object")
    return { error: "Choose your files again." };
  if ([files.schedule, files.teams].some((f) => Buffer.byteLength(f) > MAX_BYTES))
    return { error: "That file is too big: 250 KB at most. Split the season, or drop columns you don't need." };
  const source = answers.from ? await seasonSource(supabase, league, answers.from) : null;
  if (source && "error" in source) return source;
  const [{ data: venues, error: venueError }, players, { data: orgAdmin }, { data: defaults }] = await Promise.all([
    supabase.from("venues").select("*, courts(id, name)").eq("org_id", org.id).order("sort_order").returns<KnownVenue[]>(),
    allPlayers(admin),
    supabase.from("org_admins").select("role").eq("org_id", org.id).eq("user_id", user.id).maybeSingle(),
    // Only used to preselect a venue, so a failed read just means being asked
    supabase.from("league_venues").select("venue_id").eq("league_id", league.id).returns<{ venue_id: string }[]>(),
  ]);
  // Going on without them would make every venue and player in the files a new one
  if (venueError || !players) return { error: "Couldn't load your venues and players. Try again." };
  const year = Number(answers.year);
  const canAddPlaces = !!orgAdmin || (await isSiteAdmin(user));
  const extra = league as unknown as { playoffs?: unknown; tiebreakers?: Tiebreaker[] };
  const plan = planImport({
    scheduleCsv: files.schedule,
    teamsCsv: files.teams,
    answers: { ...answers, year: Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : undefined },
    sport: sportOf(league.sport),
    leagueFormat: { kind: source?.set_format ?? league.set_format, sets: source?.sets_per_match ?? league.sets_per_match },
    venues: venues ?? [],
    players,
    playoffs: source?.playoffs ?? extra.playoffs,
    tiebreakers: (source?.tiebreakers as Tiebreaker[] | null | undefined) ?? extra.tiebreakers,
    today: todayIn(league.timezone),
    canAddPlaces,
    defaultVenues: defaults?.map((d) => d.venue_id),
  });
  const blocked =
    plan.newPlaces.length && !canAddPlaces
      ? `Only an organization admin can add venues (${plan.newPlaces.slice(0, 5).join(", ")}). Pick existing ones above, or ask an organization admin to add them first.`
      : null;
  return { plan, blocked, source };
}

export async function previewImport(leagueId: string, files: Files, answers: Answers): Promise<Preview | { error: string }> {
  const admin = await requireLeagueAdmin(leagueId);
  const r = await read(admin, files, answers);
  if ("error" in r) return { error: r.error! };
  const { league, org, supabase } = admin;
  const { data: seasons } = await supabase.from("seasons").select("slug").eq("league_id", league.id).returns<{ slug: string }[]>();
  const old = await oldAddresses(supabase, org.id);
  const { games, nights, slots, venues, courts, playoffs, ...rest } = r.plan;
  const placeOf = (courtKey: string | null) => {
    const court = courts.find((c) => c.key === courtKey);
    return court ? `${venues.find((v) => v.key === court.venue)!.name}, ${court.name}` : "";
  };
  const people = rest.teams.flatMap((t) => t.players);
  const { save, ...shown } = playoffs;
  return {
    ...rest,
    view: r.plan.ready ? importView(r.plan, sportOf(league.sport)) : null,
    playoffs: shown,
    errors: rest.errors.slice(0, 50),
    warnings: rest.warnings.slice(0, 50),
    blocked: r.blocked,
    takenSlugs: (seasons ?? []).map((s) => s.slug.toLowerCase()),
    oldSlugs: old.flatMap((o) => {
      const slug = o.slug.toLowerCase();
      const name = leadsTo(old, slug, { kind: "season", league });
      return name ? [{ slug, name }] : [];
    }),
    counts: {
      games: games.length,
      results: games.filter((g) => g.status === "final" || g.status === "forfeit").length,
      playoffResults: save?.results.length ?? 0,
      players: people.length,
      newPlayers: people.filter((p) => p.choice === "new").length,
      nights: nights.filter((n) => !n.blackout).length,
    },
    times: slots[0]?.times ?? [],
    placeNames: [...venues.filter((v) => !courts.some((c) => c.venue === v.key)).map((v) => v.name), ...courts.map((c) => placeOf(c.key))],
  };
}

export async function importSeason(
  leagueId: string,
  files: Files,
  answers: Answers,
  details: { name: string; slug: string },
): Promise<{ error: string }> {
  const admin = await requireLeagueAdmin(leagueId);
  const { league, org, supabase } = admin;
  const name = String(details?.name ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!name || name.length > 100) return { error: "Give the season a name (100 characters at most)." };
  const slug = slugify(String(details.slug || name));
  if (!slug || slug.length > 100) return { error: "Use letters or numbers in the address." };
  if (RESERVED_SEASON_SLUGS.has(slug)) return { error: `"${slug}" is kept for the site. Pick another address.` };

  const r = await read(admin, files, answers);
  if ("error" in r) return { error: r.error! };
  if (r.blocked) return { error: r.blocked };
  if (!r.plan.ready) return { error: "Answer the questions and fix the file's problems first." };

  // create_season checks the address against the other leagues and seasons
  const values = { p_league: league.id, p_season: importPayload(r.plan, name, slug) };
  // The file shows one playoff for all the divisions: the season's own setup, not the league's
  const own = r.plan.playoffs.save ? r.plan.playoffs.own : undefined;
  const { data: id, error } = r.source
    ? await supabase.rpc("import_season_from", { ...values, p_from: r.source.seasonId, p_playoffs: own ?? r.source.playoffs })
    : await supabase.rpc("import_season", values);
  if (error) {
    if (error.code === "PGRST202") return { error: "Almost ready: try again in a minute." };
    if (error.code === "23505") return { error: "That address (or a name in the files) is already taken. Nothing was saved." };
    return {
      error: ["22023", "23503", "42501"].includes(error.code)
        ? `${error.message} Nothing was saved.`
        : "Couldn't import the season. Nothing was saved.",
    };
  }
  if (own && !r.source) {
    const { error: setupError } = await supabase.from("events").update({ playoffs: own }).eq("season_id", id);
    // The season is in, and its games have their scores: only the Combined playoffs switch reads off
    if (setupError) console.error("imported playoffs setup", setupError.message);
  }
  redirect(`${leagueAdminPath(org.slug, league.slug)}/seasons/${slug}`);
}
