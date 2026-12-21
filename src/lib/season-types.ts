import type { Candidate } from "./player-match";

export interface TeamImportPreviewPlayer {
  line: number;
  first_name: string;
  last_name: string;
  captain: boolean;
  /** Organization players this could be, likeliest first; none = they're new */
  candidates: Candidate[];
  /** Who the row is: a player's id, "new", or null while it's still a question */
  choice: string | null;
}

/** The admin's answers to "who is this?": a file line to a player's id or "new" */
export type ImportAnswers = Record<number, string>;

export interface TeamImportPreview {
  teams: { name: string; division: string | null; players: TeamImportPreviewPlayer[] }[];
  errors: { line: number; message: string }[];
  warnings: { line: number; message: string }[];
}
