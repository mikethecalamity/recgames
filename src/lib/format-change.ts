import type { SupabaseClient } from "@supabase/supabase-js";
import { everyRow } from "./paged";
import type { FormState } from "./types";

type Kind = "fixed" | "best_of";
export interface Format {
  set_format: Kind;
  sets_per_match: number;
}
type Own = { set_format: Kind | null; sets_per_match: number | null };
type Scored = { format: Kind; sets: number };

const named = (f: Scored, word: string) => (f.format === "best_of" ? `best of ${f.sets}` : `${f.sets} ${word}${f.sets === 1 ? "" : "s"}`);

/**
 * What changing a season's match format means for the games already scored (Mike, Dec 24): not below what one was scored
 * with, and a question first when any was played another way. Null: nothing to say. The database does the rest
 * (regular_format_changed).
 */
export function formatChange(scored: Scored[], from: Format, to: Format, word: string): FormState | null {
  if (from.set_format === to.set_format && from.sets_per_match === to.sets_per_match) return null;
  const most = Math.max(0, ...scored.map((g) => g.sets));
  if (to.sets_per_match < from.sets_per_match && most > to.sets_per_match)
    return { error: `Games already have scores with ${most} ${word}s, so this can't go down to ${to.sets_per_match}.`, undo: true };
  const next: Scored = { format: to.set_format, sets: to.sets_per_match };
  const other = scored.filter((g) => g.format !== next.format || g.sets !== next.sets);
  if (!other.length) return null;
  const were = [...new Set(other.map((g) => named(g, word)))].join(" or ");
  return {
    confirm: {
      text: `${other.length} ${other.length === 1 ? "game has" : "games have"} already been scored as ${were}. Scored games stay as they are, and games without a score change to ${named(next, word)}. Change it?`,
      value: `${next.format}-${next.sets}`,
    },
  };
}

/** The same for every season it reaches: `events` with their own settings (null follows the league), before and after. */
export async function checkFormatChange(
  db: SupabaseClient,
  events: { id: string; from: Own; to: Own }[],
  league: { from: Format; to: Format },
  word: string,
  confirmed: unknown,
): Promise<FormState | null> {
  const full = (own: Own, l: Format): Format => ({
    set_format: own.set_format ?? l.set_format,
    sets_per_match: own.sets_per_match ?? l.sets_per_match,
  });
  // Everything that changes ends up on one format: the season's new one, or the league's
  const changed = events
    .map((e) => ({ id: e.id, from: full(e.from, league.from), to: full(e.to, league.to) }))
    .filter((e) => e.from.set_format !== e.to.set_format || e.from.sets_per_match !== e.to.sets_per_match);
  const scored = await Promise.all(
    changed.map((e) =>
      everyRow<Scored & { result_status: string; match_sets: unknown[] }>((a, b) =>
        db
          .from("matches")
          .select("format, sets, result_status, match_sets(set_number)")
          .eq("event_id", e.id)
          .is("bracket_id", null)
          .neq("status", "forfeit")
          .order("id")
          .range(a, b),
      ),
    ),
  );
  // A half-entered score counts too
  const played = scored.map((list) => list.filter((g) => g.result_status !== "none" || g.match_sets.length));
  const said = changed.flatMap((e, i) => formatChange(played[i], e.from, e.to, word) ?? []);
  const refused = said.find((s) => s?.error);
  if (refused) return refused;
  const ask = said.flatMap((s) => s?.confirm ?? []);
  const value = [...new Set(ask.map((a) => a.value))].join();
  return ask.length && confirmed !== value ? { confirm: { text: ask.map((a) => a.text).join("\n\n"), value } } : null;
}
