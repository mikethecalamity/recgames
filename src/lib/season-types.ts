export interface TeamImportPreviewPlayer {
  line: number;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  captain: boolean;
  /** An existing league player this row will reuse */
  match: { player_id: string; name: string } | null;
}

export interface TeamImportPreview {
  teams: { name: string; division: string | null; players: TeamImportPreviewPlayer[] }[];
  errors: { line: number; message: string }[];
  warnings: { line: number; message: string }[];
}
