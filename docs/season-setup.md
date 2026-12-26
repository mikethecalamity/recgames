# Season setup, venues and playoffs (decided Dec 21)

Mike's decisions. RecDraft is the model for how every admin screen looks and feels: dashboards of tiles, no tab bars.

## Dashboards

- No tab bars under the organization, league or season dashboards (RecDraft has none). Tiles and back links do it.
- **Season dashboard** looks like the league and organization ones. Tiles in this order: **Settings, Venues, Teams,
  Playoffs**. A **View schedule** button opens the public schedule page, like RecDraft's "View draft board".
- **Organization dashboard** gets a **Venues** tile.

## Season settings

- Every league setting can be overridden per season (scorecards, tiebreakers, match format, playoffs, venues, …).
  The season shows the league's value until changed, with a way back to "Same as the league". Stored as nulls on
  `events` (null = the league's), as the schema already does.
- Season dates: start and end, how often it plays (weekly), and dates it doesn't play (blackouts: listed, no games).

## Venues

- The organization keeps the venue list: name, address, notes, zero or more courts (a park has none).
- A league picks its default venues; each season picks its venues, courts and time slots, starting from the
  league's. A park season can have one time slot.

## Playoffs

Set up on the league (default for new seasons), overridable per season. A list of brackets, each added, set up and
saved on its own:

- **Name** (e.g. "Toilet Bowl", "Finals"), **type** (single or double elimination) and **number of teams** (any size;
  byes for the top seeds).
- Double elimination: a switch for the **second final** (if the team from the losers' side wins the final, both have one
  loss and they play again). Single elimination: optional third-place game.
- **Seeds:** one row per seed (1…N), each with a dropdown: "1st seed", "2nd seed", … (regular-season standings), the
  league's teams by name, and other brackets' results: "Winner of <bracket name>" (and "Runner-up of"). BVLA: Toilet Bowl =
  5-team double elimination of seeds 4–8 (the bottom five); Finals = seeds 1–3 plus "Toilet Bowl winner" as the 4th.
- **Match format:** one rule for the whole bracket, or per round (e.g. Finals: semifinals best of 3, final best of 5;
  Toilet Bowl: one set every game).
- **Dates and times:** one or more dates for each bracket, each with its own start time, and the time per set. Matches are
  placed in round order: a game that depends on another starts at least one game length after it. Times are
  approximate ("done when they're done"); admins can move games by hand and reset them (`docs/spec/playoffs.md`, "Playoff games").
- **Fill** and **Clear** for each bracket, on the season's dashboard: once the regular season is complete, Fill puts the teams
  in the bracket's seed slots. Until then it shows placeholders ("Seed 1", "Winner of Semifinal 2").

## Public schedule page

- Its own public page (the season's "View schedule"): each night with times, courts, the teams and the scores once
  entered; then the playoff games with their times; then the brackets at the bottom, with placeholders until the
  teams are known.

## Playoffs: data (contract for the builders)

Stored as JSON: `leagues.playoffs` (the default) and `events.playoffs` (null = the league's), parsed at the boundary
into these types (`src/lib/games/playoffs.ts`):

```ts
type SeedPick =
  | { kind: "seed"; seed: number } // "3rd seed": regular-season standings (within the division if perDivision)
  | { kind: "team"; team: string } // a team by id (seasons only; a league template can't name teams)
  | { kind: "championOf"; bracket: string } // "<Bracket> winner"
  | { kind: "runnerUpOf"; bracket: string }; // "<Bracket> runner-up"

interface PlayoffBracket {
  key: string; // stable slug, e.g. "toilet-bowl"
  name: string;
  kind: "single" | "double";
  size: number; // teams, 2…32
  thirdPlace: boolean; // single only
  reset: boolean; // double only: second final if the losers'-side team wins the first
  perDivision: boolean;
  seeds: SeedPick[]; // length = size, seed 1 first
  format: { all: MatchFormat } | { byRound: Record<string, MatchFormat> }; // round keys "W1", "L2", "F1", "F2" (reset)
  schedule: { dates: string[]; startTime: string; startTimes?: string[]; minutesPerSet: number }; // startTimes: each date's own, by position
}
```

- `toBracketDefs(config, divisions)` turns the config into `brackets.ts` `BracketDef`s (one per division when
  `perDivision`), mapping seed picks to entrants.
- `roundsOf(kind, size, reset)` lists a bracket's round keys and names, for the per-round format editor.
- `placePlayoffGames(matches, { ...schedule, courts })` gives each match a date, time and court: in
  round order, a game starts no earlier than one game length after every game it depends on, using the season's
  courts in parallel. Pure, tested.
- A game moved by hand (`move_playoff_games`) has `matches.moved` set; saving the playoffs again keeps it there while its bracket has the
  same games.
- Saving a season's playoffs builds the bracket rows and placeholder matches (`save_brackets`); **Fill playoff seeds**
  later sets the teams from the final standings and other brackets' results.
