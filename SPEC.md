# RecGames: product spec

Schedules, standings and brackets for rec leagues. The sister app to RecDraft: draft the teams there, play the games
here. Built first for BVLA (volleyball), for any league from the start.

This describes RecGames as it is. Open work is in `TODO.md`; the original plan and the decisions since are in
`docs/handoff.md`.

## Status

Foundation only: the stack, the season engine (pure functions with tests) and the first database migration. No
admin or public pages yet.

## Hierarchy

```
League            (sport, time zone, privacy, scorecard mode, tiebreaker order, set format and scoring)
 ├─ Venue ─ Court
 ├─ Player        (+ private contacts; + conflict rules "never at the same time")
 │   └─ Official  (a ref; non-playing refs are players who aren't on a team)
 └─ Season ─ Division, Team ─ roster (captain flag)
     └─ Event     (what's played; a season has one, tournaments later have none)
         ├─ Time slots, courts used, nights (with blackouts, playoff nights)
         ├─ Scheduling rules (schedule_rules) and team requests (preferred byes, early/late)
         ├─ Matches ─ sets
         ├─ Brackets (linked through match feed pointers; best of N per bracket)
         ├─ Ref assignments (season, court, night, match)
         └─ Links (captain, player, ref)
```

## Season engine (`src/lib/games`)

All pure, all tested (`npx vitest run`).

- **Round robin** (`round-robin.ts`): circle method, single or double (or more cycles), one bye a round for odd
  counts. Home/away within one game of even per cycle (exactly even over a double). The second cycle never starts
  with a rematch, or a repeat bye, of the round before.
- **Night placement** (`slotting.ts`): puts a night's games into time slots and courts, keeping each team's early/late
  and court counts as even as possible over the season, and keeping teams whose players conflict in different slots.
  Clashes it can't avoid are reported (including when the two teams play each other).
- **Season builder** (`schedule.ts`) ties the two together with play dates (`dates.ts`: weekly, blackouts push the
  season back).
- **Clash checks** (`check-schedule.ts`) for the drag-and-drop builder: court or team double-booked (errors), blackout
  dates (error), a team twice in a week, kept-apart teams at the same time, back-to-back rematches (warnings).
- **Sets** (`sets.ts`): fixed sets (every set counts: BVLA's regular season) or best of N (playoffs). Ties in a set
  only where the league allows draws. Volleyball scoring (to 25, last set to 15, win by 2) gives warnings, not errors.
  Forfeits count as every set needed, no points.
- **Standings** (`standings.ts`): the league's ordered tiebreakers from set %, match record, head-to-head, point %,
  point difference, sets won. Head-to-head is set % in the games among the teams still tied; when a tiebreaker splits a
  group, each smaller group starts over from the first tiebreaker. Teams level on everything share a rank. Standings are
  worked out from results each time, never stored.
- **Brackets** (`brackets.ts`): single elimination (optional third-place game) and double elimination (optional reset
  final), standard seeding with byes for the top seeds, linked brackets (entrants can be another bracket's round losers,
  e.g. the Toilet Bowl), a match length per bracket, and the feed pointers the database follows.
- **Scorecards** (`scorecard.ts`): scorecard mode (league default, season override); the ref for a match (match →
  night on a court → night → season on a court → season; "no ref" can override); who may enter and confirm a score.
- **Links** (`links.ts`): 24-character tokens; ref links expire at midnight in the league's time zone.
- **Team import** (`team-import.ts`): one row per player (Team, First name, Last name, Email, Phone, Captain,
  Division); explains every problem by line.

## Database (`supabase/migrations`)

- RLS on every table. The public reads public leagues and seasons; private ones are admins only. Contact info,
  conflict rules, team requests, links and the activity log are admins only.
- `save_schedule`, `save_brackets` and `save_match_result` each do their work in one transaction. Results can't be
  changed by plain updates, even by admins. `save_match_result` totals the sets, decides the winner, moves teams on
  in brackets (or back, when a result is corrected before the next game starts), turns the reset final on or off, and
  logs admin changes.
- Captain, player and ref links are checked on the server, which then calls `save_match_result` with the secret key.
- Every change to matches, sets, nights, brackets, ref assignments, teams and events sends one "changed" message per
  transaction on topic `event:<id>`.
- `npm run db:test` applies the migrations to a throwaway local Postgres and runs `supabase/test/*.test.sql`.
