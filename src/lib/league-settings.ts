import { columnsFor, SPORTS, sportOf, tiebreakersFor } from "./games/sports";
import { cleanUrl } from "./url";
import { isScoreEntry, type ScoreRole } from "./games/scorecard";
import {
  isLead,
  isLinkDays,
  isRemind,
  isPlayoffRefs,
  isRefCards,
  isSendBy,
  type RefCards,
  type SendBy,
  type PlayoffRefs,
} from "./games/scorecard-send";

export interface LeagueSettingsInput {
  name?: string;
  homepage_url?: string | null;
  sport: string;
  timezone: string;
  score_entry: ScoreRole[];
  scorecards_auto: boolean;
  scorecard_lead?: number;
  scorecard_remind?: number;
  scorecard_refs?: RefCards;
  scorecard_playoffs?: PlayoffRefs;
  scorecard_days?: number;
  scorecard_channel?: SendBy;
  tiebreakers: string[];
  standings_columns: string[];
  set_format: "fixed" | "best_of";
  sets_per_match: number;
  team_count: number | null;
  period_scores: boolean;
  has_refs?: boolean;
}

const int = (v: unknown, min: number, max: number): number | null => {
  const n = Number(v);
  return v !== "" && v != null && Number.isInteger(n) && n >= min && n <= max ? n : null;
};

const validTimezone = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

/**
 * Reads and checks the league settings form. Tiebreakers come as a comma-separated list in priority order
 * (field "tiebreakers", or repeated fields); standings columns the same way. `currentSport` is the league's saved sport: picking a different one
 * resets the tiebreakers, columns and match format to that sport's defaults, so switching always works.
 */
export function parseLeagueSettings(form: FormData, currentSport?: string): { settings: LeagueSettingsInput } | { error: string } {
  // With one league the form has no name or homepage: they're left as they are
  const named = form.has("name");
  const name = String(form.get("name") ?? "").trim();
  if (named && !name) return { error: "The league needs a name." };
  if (name.length > 100) return { error: "That name is too long (100 characters max)." };
  const homepage = cleanUrl(form.get("homepage_url"));
  if ("error" in homepage) return { error: homepage.error };

  const sportKey = String(form.get("sport") ?? "").trim();
  if (!SPORTS.some((x) => x.key === sportKey)) return { error: "Pick a sport." };
  const sport = sportOf(sportKey);
  const timezone = String(form.get("timezone") ?? "").trim();
  if (!timezone || !validTimezone(timezone)) return { error: "Pick a valid time zone." };

  const entry = form.getAll("score_entry").map(String);
  if (!isScoreEntry(entry)) return { error: "Pick who can enter scores." };

  const scorecard: Pick<
    LeagueSettingsInput,
    "scorecard_lead" | "scorecard_remind" | "scorecard_refs" | "scorecard_playoffs" | "scorecard_days" | "scorecard_channel"
  > = {};
  const lead = form.get("scorecard_lead");
  if (lead !== null) {
    if (!isLead(Number(lead)) || lead === "") return { error: "Pick when scorecards go out." };
    scorecard.scorecard_lead = Number(lead);
  }
  const remind = form.get("scorecard_remind");
  if (remind !== null) {
    if (!isRemind(Number(remind))) return { error: "Pick when to remind them." };
    scorecard.scorecard_remind = Number(remind);
  }
  const refs = form.get("scorecard_refs");
  if (refs !== null) {
    if (!isRefCards(refs)) return { error: "Pick what refs get." };
    scorecard.scorecard_refs = refs;
  }
  const playoffs = form.get("scorecard_playoffs");
  if (playoffs !== null) {
    if (!isPlayoffRefs(playoffs)) return { error: "Pick which refs get the playoffs." };
    scorecard.scorecard_playoffs = playoffs;
  }
  const days = form.get("scorecard_days");
  if (days !== null) {
    if (!isLinkDays(Number(days))) return { error: "The link can work for 1 to 30 days." };
    scorecard.scorecard_days = Number(days);
  }

  const channel = form.get("scorecard_channel");
  if (channel !== null) {
    if (!isSendBy(channel)) return { error: "Pick how scorecards are sent." };
    scorecard.scorecard_channel = channel;
  }

  const list = (name: string) =>
    form
      .getAll(name)
      .flatMap((v) => String(v).split(","))
      .map((t) => t.trim())
      .filter(Boolean);
  let tiebreakers: string[];
  let columns: string[];
  let format: string;
  let sets: number | null;
  if (sportKey !== currentSport) {
    tiebreakers = sport.tiebreakers;
    columns = sport.columns;
    format = sport.format.kind;
    sets = sport.format.sets;
  } else {
    tiebreakers = list("tiebreakers");
    const allowed: string[] = tiebreakersFor(sport);
    if (!tiebreakers.length) return { error: "Pick at least one tiebreaker." };
    if (tiebreakers.some((t) => !allowed.includes(t)) || new Set(tiebreakers).size !== tiebreakers.length) {
      return { error: "Those tiebreakers aren't valid." };
    }
    columns = list("standings_columns");
    const shown: string[] = columnsFor(sport);
    if (!columns.length) return { error: "Pick at least one standings column." };
    if (columns.some((c) => !shown.includes(c)) || new Set(columns).size !== columns.length) {
      return { error: "Those standings columns aren't valid." };
    }
    if (sport.scoring === "score") {
      format = "fixed";
      sets = 1;
    } else {
      format = String(form.get("set_format") ?? "");
      if (format !== "fixed" && format !== "best_of") return { error: "Pick a set format." };
      sets = int(form.get("sets_per_match"), 1, 9);
      if (sets === null) return { error: "Sets per match must be between 1 and 9." };
      if (format === "best_of" && sets % 2 === 0) return { error: "Best of needs an odd number." };
    }
  }

  const teamCountRaw = form.get("team_count");
  const teamCount = teamCountRaw === null || teamCountRaw === "" ? null : int(teamCountRaw, 2, 64);
  if (teamCountRaw !== null && teamCountRaw !== "" && teamCount === null) return { error: "Max number of teams must be between 2 and 64." };

  return {
    settings: {
      ...(named && { name }),
      ...(form.has("homepage_url") && { homepage_url: homepage.url }),
      sport: sportKey,
      timezone,
      score_entry: entry,
      scorecards_auto: form.get("scorecards_auto") === "on",
      ...scorecard,
      // A switch: absent means off, on a form that has it
      ...(form.has("asks_refs") && { has_refs: form.get("has_refs") === "on" }),
      tiebreakers,
      standings_columns: columns,
      set_format: format as "fixed" | "best_of",
      sets_per_match: sets,
      team_count: teamCount,
      period_scores: sport.scoring === "score" && form.get("period_scores") === "on",
    },
  };
}

/** Names of the settings that differ, for the activity log. */
export function changedKeys(before: object, after: object): string[] {
  const b = before as Record<string, unknown>;
  const a = after as Record<string, unknown>;
  return Object.keys(a).filter((k) => JSON.stringify(b[k] ?? null) !== JSON.stringify(a[k] ?? null));
}

/** What a league made from nothing has (the leagues table's defaults), for a template made from nothing. */
export const FRESH_LEAGUE: Pick<
  LeagueSettingsInput,
  "sport" | "timezone" | "score_entry" | "tiebreakers" | "standings_columns" | "set_format" | "sets_per_match"
> = {
  sport: sportOf(null).key,
  timezone: "America/New_York",
  score_entry: ["captains"],
  tiebreakers: sportOf(null).tiebreakers,
  standings_columns: sportOf(null).columns,
  set_format: sportOf(null).format.kind,
  sets_per_match: sportOf(null).format.sets,
};
