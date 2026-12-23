import type { SupabaseClient } from "@supabase/supabase-js";
import { regularEnd } from "@/lib/games/season-playoffs";
import { everyRow } from "@/lib/paged";

/** When this season's regular games are over (regularEnd), from what's saved. Throws when it can't be read. */
export async function loadRegularEnd(db: SupabaseClient, eventId: string, timeZone: string) {
  const [games, nights, slots] = await Promise.all([
    everyRow<{ starts_at: string | null; status: string; exhibition: boolean }>((a, b) =>
      db.from("matches").select("starts_at, status, exhibition").eq("event_id", eventId).is("bracket_id", null).order("id").range(a, b),
    ),
    everyRow<{ plays_on: string }>((a, b) =>
      db
        .from("event_days")
        .select("plays_on")
        .eq("event_id", eventId)
        .eq("is_playoffs", false)
        .eq("is_blackout", false)
        .order("plays_on")
        .range(a, b),
    ),
    everyRow<{ weekday: number | null; starts_at: string }>((a, b) =>
      db.from("event_slots").select("weekday, starts_at").eq("event_id", eventId).order("id").range(a, b),
    ),
  ]);
  return regularEnd(
    games,
    nights.map((n) => n.plays_on),
    slots,
    timeZone,
  );
}
