/** What a server action reports back to its form. */
export type FormState = { error?: string; message?: string } | undefined;

export type AdminRole = "owner" | "admin";

/** Who can enter scores: ref only, either captain (other confirms), or anyone on either roster. */
export type ScorecardMode = "ref" | "captains" | "players";

export interface League {
  id: string;
  slug: string;
  name: string;
  homepage_url: string | null;
  is_private: boolean;
  sms_consent_at: string | null;
  sms_consent_by: string | null;
  sport: string;
  timezone: string;
  scorecard_mode: ScorecardMode;
  tiebreakers: string[];
  set_format: "fixed" | "best_of";
  sets_per_match: number;
  set_to: number;
  last_set_to: number | null;
  win_by: number;
  created_at: string;
}
