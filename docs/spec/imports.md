# Imports

Bringing in seasons and teams. The file formats are in `docs/season-import.md`, and how divisions come in is in `docs/spec/divisions.md`. Part of the spec: start at `SPEC.md`.

## Imports

- **Import a season** (one link above the Active seasons box, not in it; a finished season goes to Past seasons by itself; `season-import.ts`; the files are explained in `docs/season-import.md`): a schedule CSV and an optional teams CSV make a new season, scores and
  playoffs included. Before saving, a preview shows the schedule, the checker, filled brackets and what looks wrong.
- **Import teams** (season → Teams): Team, Division, First name, Last name, Captain. No contact info.
- **Team import** (`team-import.ts`): one row per player (Team, First name, Last name, Captain); explains every problem by line.
