/** What a server action reports back to its form. */
export type FormState = { error?: string; message?: string } | undefined;

export type AdminRole = "owner" | "admin";

/** Who can enter scores: ref only, either captain (other confirms), or anyone on either roster. */
export type ScorecardMode = "ref" | "captains" | "players";

/** What a player needs on file: a phone or an email, only one of them, or both. */
export type ContactRule = "either" | "email" | "phone" | "both";

export interface Organization {
  id: string;
  slug: string;
  name: string;
  is_private: boolean;
  multiple_leagues: boolean;
  contact_rule: ContactRule;
  sms_consent_at: string | null;
  sms_consent_by: string | null;
  created_at: string;
}

export interface League {
  id: string;
  org_id: string;
  /** The organization's main league (exactly one each) */
  is_main: boolean;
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
  created_at: string;
}
