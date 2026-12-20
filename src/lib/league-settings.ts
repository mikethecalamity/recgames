import { TIEBREAKERS } from "./games/standings";
import { cleanUrl } from "./url";
import type { ScorecardMode } from "./types";

export interface LeagueSettingsInput {
  name: string;
  homepage_url: string | null;
  is_private: boolean;
  sport: string;
  timezone: string;
  scorecard_mode: ScorecardMode;
  tiebreakers: string[];
  set_format: "fixed" | "best_of";
  sets_per_match: number;
  set_to: number;
  last_set_to: number | null;
  win_by: number;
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
 * (field "tiebreakers", or repeated fields).
 */
export function parseLeagueSettings(form: FormData): { settings: LeagueSettingsInput } | { error: string } {
  const name = String(form.get("name") ?? "").trim();
  if (!name) return { error: "The league needs a name." };
  if (name.length > 100) return { error: "That name is too long (100 characters max)." };
  const homepage = cleanUrl(form.get("homepage_url"));
  if ("error" in homepage) return { error: homepage.error };

  const sport = String(form.get("sport") ?? "").trim();
  if (!sport || sport.length > 40) return { error: "Enter a sport (40 characters max)." };
  const timezone = String(form.get("timezone") ?? "").trim();
  if (!timezone || !validTimezone(timezone)) return { error: "Pick a valid time zone." };

  const mode = String(form.get("scorecard_mode") ?? "");
  if (mode !== "ref" && mode !== "captains" && mode !== "players") return { error: "Pick who can enter scores." };

  const raw = form.getAll("tiebreakers").flatMap((v) => String(v).split(","));
  const tiebreakers = raw.map((t) => t.trim()).filter(Boolean);
  const allowed = TIEBREAKERS as readonly string[];
  if (!tiebreakers.length) return { error: "Pick at least one tiebreaker." };
  if (tiebreakers.some((t) => !allowed.includes(t)) || new Set(tiebreakers).size !== tiebreakers.length) {
    return { error: "Those tiebreakers aren't valid." };
  }

  const format = String(form.get("set_format") ?? "");
  if (format !== "fixed" && format !== "best_of") return { error: "Pick a set format." };
  const sets = int(form.get("sets_per_match"), 1, 9);
  if (sets === null) return { error: "Sets per match must be between 1 and 9." };
  const setTo = int(form.get("set_to"), 1, 100);
  if (setTo === null) return { error: "Sets go to a number between 1 and 100." };
  const lastRaw = form.get("last_set_to");
  const lastSetTo = lastRaw === "" || lastRaw == null ? null : int(lastRaw, 1, 100);
  if (lastRaw !== "" && lastRaw != null && lastSetTo === null) return { error: "The last set goes to a number between 1 and 100." };
  const winBy = int(form.get("win_by"), 1, 10);
  if (winBy === null) return { error: "Win by must be between 1 and 10." };

  return {
    settings: {
      name,
      homepage_url: homepage.url,
      is_private: form.get("is_private") === "on",
      sport,
      timezone,
      scorecard_mode: mode,
      tiebreakers,
      set_format: format,
      sets_per_match: sets,
      set_to: setTo,
      last_set_to: lastSetTo,
      win_by: winBy,
    },
  };
}

/** Names of the settings that differ, for the activity log. */
export function changedKeys(before: object, after: object): string[] {
  const b = before as Record<string, unknown>;
  const a = after as Record<string, unknown>;
  return Object.keys(a).filter((k) => JSON.stringify(b[k] ?? null) !== JSON.stringify(a[k] ?? null));
}
