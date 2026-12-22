import { refsSummary } from "@/lib/games/refs";
import { Tile } from "../../../../../seasons-card";
import type { Db } from "../../../refs/load";
import { seasonRefs } from "./load";

export async function SeasonRefsTile({ href, supabase, eventId }: { href: string; supabase: Db; eventId: string }) {
  // A failed read isn't "no refs"
  const data = await seasonRefs(supabase, eventId).catch(() => null);
  return (
    <Tile href={href} title="Referees" icon="🧑‍⚖️">
      {!data
        ? "Couldn't load refs"
        : data.ids.length
          ? refsSummary(data.ids.length, data.courtIds, data.assignments)
          : "Who refs each court"}
    </Tile>
  );
}
