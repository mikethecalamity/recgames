import type { PrivacyColumns } from "./privacy";
import type { Socials } from "./socials";

/** What a server action reports back to its form. `confirm` asks before going on: its button sends the form again with "confirmed" set to `value`. */
export type FormState =
  | {
      error?: string;
      message?: string;
      confirm?: { text: string; value: string };
      /** With an error, in a form that saves by itself: put the boxes back to what's saved */
      undo?: boolean;
    }
  | undefined;

export type AdminRole = "owner" | "admin";

/** What a player needs on file: a phone or an email, only one of them, or both. */
export type ContactRule = "phone" | "email" | "both";

export interface Organization extends PrivacyColumns, Socials {
  id: string;
  slug: string;
  name: string;
  is_private: boolean;
  multiple_leagues: boolean;
  contact_rule: ContactRule;
  /** The Players table's default sort */
  name_sort?: "first" | "last";
  logo_path?: string | null;
  /** The homepage's About block: text or HTML as typed (show it with RichText) */
  about?: string;
  sms_consent_at: string | null;
  sms_consent_by: string | null;
  created_at: string;
}

/** One of an organization's own pages. */
export interface OrgPage {
  id: string;
  /** The page it sits under in the menu */
  parent_id: string | null;
  slug: string;
  title: string;
  /** Text or HTML as typed (show it with RichText) */
  body: string;
}

export interface League extends PrivacyColumns {
  id: string;
  org_id: string;
  /** The only league of an organization with one: it lives at the organization's own address */
  is_main: boolean;
  slug: string;
  name: string;
  homepage_url: string | null;
  /** How its sponsors combine with the organization's (sponsors.ts) */
  sponsors_mode?: "none" | "org" | "add" | "own";
  /** Single-score sports: a score by quarter, half, period or inning on each match page */
  period_scores?: boolean;
  is_private: boolean;
  sms_consent_at: string | null;
  sms_consent_by: string | null;
  sport: string;
  timezone: string;
  /** Who enters scores (admins always can); see src/lib/games/scorecard.ts */
  score_entry: ("refs" | "coaches" | "captains" | "players")[];
  /** New seasons start with automatic scorecards on; each season has its own switch */
  scorecards_auto?: boolean;
  /** False: no ref screens or choices anywhere (true when it hasn't landed) */
  has_refs?: boolean;
  scorecard_lead?: number;
  scorecard_remind?: number;
  scorecard_refs?: "night" | "game";
  scorecard_playoffs?: "assigned" | "all";
  scorecard_days?: number;
  scorecard_channel?: "text" | "email" | "both";
  tiebreakers: string[];
  /** Null (or not there yet) = the sport's default columns */
  standings_columns?: string[] | null;
  set_format: "fixed" | "best_of";
  sets_per_match: number;
  team_count: number | null;
  logo_path?: string | null;
  created_at: string;
}

export type FieldType = "number" | "text" | "choice";

/** An organization's own player column (like a DUPR rating); values live in player_field_values (staff-only) by id. */
export interface CustomField {
  id: string;
  org_id: string;
  name: string;
  type: FieldType;
  options: string[];
  sort_order: number;
  /** Offered as a sort (value shown under each name) */
  sortable: boolean;
}

export interface Player {
  id: string;
  org_id: string;
  slug: string;
  first_name: string;
  last_name: string;
  photo_path: string | null;
  /** The square cut from the original (kept at sourcePath(photo_path)), for re-cropping. */
  photo_crop: { x: number; y: number; size: number } | null;
  active: boolean;
  created_at: string;
}

export interface PlayerContact {
  player_id: string;
  phone: string | null;
  email: string | null;
}

/** Staff-only custom field values: { [custom_field_id]: number | string } */
export type FieldValues = Record<string, string | number>;
export type PlayerWithContact = Player & {
  player_contacts: PlayerContact | null;
  player_field_values: { values: FieldValues } | null;
};
export const fieldValuesOf = (p: { player_field_values?: { values: FieldValues } | null }): FieldValues =>
  p.player_field_values?.values ?? {};
