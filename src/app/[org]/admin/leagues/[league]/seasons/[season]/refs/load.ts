import type { RefAssignment } from "@/lib/games/scorecard";
import { must, type Db } from "../../../refs/load";

/** The season's refs, its usual refs and swaps, and the courts it uses (set up for it, or with games on them). */
export async function seasonRefs(db: Db, eventId: string) {
  const [chosen, rules, set, used] = await Promise.all([
    db
      .from("event_officials")
      .select("official_id")
      .eq("event_id", eventId)
      .then((r) => must<{ official_id: string }[]>(r)),
    db
      .from("ref_assignments")
      .select("official_id, match_id, day_id, court_id")
      .eq("event_id", eventId)
      .limit(2000)
      .then((r) => must<{ official_id: string | null; match_id: string | null; day_id: string | null; court_id: string | null }[]>(r)),
    db
      .from("event_courts")
      .select("court_id")
      .eq("event_id", eventId)
      .then((r) => must<{ court_id: string }[]>(r)),
    db
      .from("matches")
      .select("court_id")
      .eq("event_id", eventId)
      .not("court_id", "is", null)
      .limit(2000)
      .then((r) => must<{ court_id: string }[]>(r)),
  ]);
  return {
    ids: chosen.map((c) => c.official_id),
    assignments: rules.map(
      (a): RefAssignment => ({ officialId: a.official_id, matchId: a.match_id, dayId: a.day_id, courtId: a.court_id }),
    ),
    courtIds: [...new Set([...set, ...used].map((c) => c.court_id))],
  };
}
