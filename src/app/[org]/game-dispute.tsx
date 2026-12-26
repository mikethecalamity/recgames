import { sportOf } from "@/lib/games/sports";
import { createPublicClient } from "@/lib/supabase/server";
import { cache } from "react";
import { NotRight } from "./not-right";

/** Whether signed-out visitors can see this season and it isn't archived (not when an admin views a private one). */
export const disputableSeason = cache(async (seasonId: string): Promise<boolean> => {
  const { data } = await createPublicClient().from("seasons").select("*").eq("id", seasonId).maybeSingle<{ archived_at?: string | null }>();
  // A failed read just leaves the button off; the server checks again anyway
  return !!data && !data.archived_at;
});

interface Game {
  id: string;
  status: string;
  home_team_id: string | null;
  winner_team_id: string | null;
  format: "fixed" | "best_of";
  sets: number;
  match_sets: { set_number: number; home_points: number; away_points: number }[];
}

/** "Not right?" for a finished game; nothing for any other. */
export function GameDispute({ game, home, away, sport }: { game: Game; home: string; away: string; sport: string }) {
  if (game.status !== "final" && game.status !== "forfeit") return null;
  return (
    <NotRight
      matchId={game.id}
      home={home}
      away={away}
      format={{ kind: game.format, sets: game.sets, ties: sportOf(sport).ties }}
      setWord={sportOf(sport).set}
      score={{
        status: game.status,
        forfeit: game.status === "forfeit" ? (game.winner_team_id === game.home_team_id ? "home" : "away") : null,
        sets: [...game.match_sets].sort((a, b) => a.set_number - b.set_number).map((s) => ({ home: s.home_points, away: s.away_points })),
      }}
    />
  );
}
