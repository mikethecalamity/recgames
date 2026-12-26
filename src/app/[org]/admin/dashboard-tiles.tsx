import { everyRow } from "@/lib/paged";
import { effectiveScorecards } from "@/lib/games/scorecard-send";
import { possibleDuplicates } from "@/lib/duplicates";
import type { requireOrgStaff } from "@/lib/auth";
import { entryLabel } from "@/lib/games/scorecard";
import { sportOf } from "@/lib/games/sports";
import type { ContactRule, League } from "@/lib/types";
import { TIME_ZONES } from "./leagues/[league]/settings/league-settings";
import { Tile } from "./seasons-card";

const CONTACT: Record<ContactRule, string> = {
  phone: "Players need a phone",
  email: "Players need an email",
  both: "Players need a phone and email",
};

export const contactSummary = (rule: ContactRule) => CONTACT[rule];

/** "Indoor volleyball · Eastern · Scores: captains · Best of 3" */
export function settingsSummary(league: League): string {
  const sport = sportOf(league.sport);
  return [
    sport.label,
    TIME_ZONES.find(([v]) => v === league.timezone)?.[1],
    `Scores: ${entryLabel(effectiveScorecards(league).entry).toLowerCase()}`,
    sport.scoring === "sets" &&
      (league.set_format === "best_of"
        ? `Best of ${league.sets_per_match}`
        : `${league.sets_per_match} set${league.sets_per_match === 1 ? "" : "s"}`),
  ]
    .filter(Boolean)
    .join(" · ");
}

export async function PlayersTile({
  orgId,
  orgSlug,
  supabase,
}: {
  orgId: string;
  orgSlug: string;
  supabase: Awaited<ReturnType<typeof requireOrgStaff>>["supabase"];
}) {
  const players = await everyRow<{
    id: string;
    slug: string;
    first_name: string;
    last_name: string;
    player_contacts: { email: string | null; phone: string | null } | null;
  }>((from, to) =>
    supabase
      .from("players")
      .select("id, slug, first_name, last_name, player_contacts(email, phone)")
      .eq("org_id", orgId)
      .order("id")
      .range(from, to),
  ).catch(() => null);
  // One tile that can't load doesn't take the dashboard down
  if (!players)
    return (
      <Tile href={`/${orgSlug}/admin/players`} title="Players" icon="people">
        Couldn&apos;t load. Reload the page.
      </Tile>
    );
  // Same email or phone counts too, as on the Players page
  const duplicates = (
    await possibleDuplicates(
      supabase,
      orgId,
      players.map((p) => ({ ...p, email: p.player_contacts?.email ?? null, phone: p.player_contacts?.phone ?? null })),
    )
  ).length;
  return (
    <Tile href={`/${orgSlug}/admin/players`} title="Players" icon="people">
      {players.length ? `${players.length} player${players.length === 1 ? "" : "s"}` : "Add your players and their info"}
      {duplicates > 0 && (
        <span className="text-amber-600 dark:text-amber-400">
          {" "}
          · {duplicates} possible duplicate{duplicates === 1 ? "" : "s"}
        </span>
      )}
    </Tile>
  );
}
