import { Tile } from "../../../../../seasons-card";
import type { createClient } from "@/lib/supabase/server";

/** "42 of 56 scores in · 1 dispute" */
export async function ScoresTile({
  href,
  supabase,
  eventId,
}: {
  href: string;
  supabase: Awaited<ReturnType<typeof createClient>>;
  eventId: string;
}) {
  const games = () =>
    supabase
      .from("matches")
      .select("id", { count: "exact", head: true })
      .eq("event_id", eventId)
      .not("home_team_id", "is", null)
      .not("away_team_id", "is", null)
      .not("status", "in", "(cancelled,postponed)");
  const [all, scored, disputes] = await Promise.all([
    games(),
    games().neq("result_status", "none"),
    supabase
      .from("score_disputes")
      .select("id, matches!inner(event_id)", { count: "exact", head: true })
      .eq("matches.event_id", eventId)
      .eq("status", "open"),
  ]);
  // A failed count isn't zero
  const failed = all.error || scored.error;
  const open = disputes.error ? 0 : (disputes.count ?? 0);
  return (
    <Tile href={href} title="Scores" icon="scores">
      {failed
        ? "Enter and check scores"
        : all.count
          ? `${scored.count} of ${all.count} score${all.count === 1 ? "" : "s"} in`
          : "No games yet"}
      {open > 0 && (
        <span className="text-amber-700 dark:text-amber-400">
          {" "}
          · {open} dispute{open === 1 ? "" : "s"}
        </span>
      )}
    </Tile>
  );
}
