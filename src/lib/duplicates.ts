import "server-only";
import type { requireOrgStaff } from "./auth";
import { findDuplicatePairs, type DuplicatePair, type NamedPlayer } from "./name-match";

type Db = Awaited<ReturnType<typeof requireOrgStaff>>["supabase"];

/** Possible duplicate players for Merge & fix, minus pairs marked "Not the same". */
export async function possibleDuplicates<P extends NamedPlayer & { id: string }>(
  supabase: Db,
  orgId: string,
  players: P[],
): Promise<DuplicatePair<P>[]> {
  const { data: dismissed } = await supabase
    .from("player_merge_dismissals")
    .select("player_a, player_b")
    .eq("org_id", orgId)
    .returns<{ player_a: string; player_b: string }[]>();
  const notSame = new Set((dismissed ?? []).map((d) => `${d.player_a}:${d.player_b}`));
  return findDuplicatePairs(players).filter(({ a, b }) => !notSame.has([a.id, b.id].sort().join(":")));
}
