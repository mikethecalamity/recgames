/** What a server action reports back to its form. */
export type FormState = { error?: string; message?: string } | undefined;

export type AdminRole = "owner" | "admin";

/** Who can enter scores: ref only, either captain (other confirms), or anyone on either roster. */
export type ScorecardMode = "ref" | "captains" | "players";

export interface League {
  id: string;
  slug: string;
  name: string;
  is_private: boolean;
  sport: string;
  timezone: string;
  scorecard_mode: ScorecardMode;
  tiebreakers: string[];
  created_at: string;
}
