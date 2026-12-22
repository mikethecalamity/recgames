import { Tile } from "../../../seasons-card";
import type { Db } from "./load";

export async function LeagueRefsTile({ href, supabase, leagueId }: { href: string; supabase: Db; leagueId: string }) {
  const { count, error } = await supabase
    .from("league_officials")
    .select("official_id", { count: "exact", head: true })
    .eq("league_id", leagueId)
    .eq("active", true);
  return (
    <Tile href={href} title="Referees" icon="🧑‍⚖️">
      {error ? "Couldn't load refs" : count ? `${count} ref${count === 1 ? "" : "s"}` : "Who refs your games"}
    </Tile>
  );
}
