# The schedule

The schedule page, the generator and its rules, Swiss, and moving a night. With divisions, also read `docs/spec/divisions.md`. Part of the spec: start at `SPEC.md`.

## Schedule page

- **Schedule page** (season → Schedule): see the rest of this page. Export: CSV, or LeagueLobster's format.

- **Games by hand:** add, move, swap, remove or lock any game. A trash can on each game, and one in the corner of
  each day for all its games (Mike, Dec 23), ask first; games with a result stay, and nothing is saved until **Save schedule**.
  **Edit** has an Exhibition checkbox (Mike, Dec 23): an exhibition is always locked. **Import schedule** loads a CSV into the season (Date, Time,
  Venue, Type, Team 1, Team 2): its games come in locked, and names that don't match are asked about.
- **Generate** fills in the rest around locked games. The admin sets how many games, the
  rule order, team conflicts, games per week (several game days) and how long to try. **This is good** stops early with the
  best so far; **Improve** works from the schedule on the page.
- **Clear unlocked** and **Clear all** (Mike, Dec 23), by Generate, each after a confirm: every unlocked game, or every game, locked
  ones and exhibitions too. Games with a result always stay, and nothing is final until Save schedule.
- **A day's lock** (Mike, Dec 23), by its trash can, locks or unlocks all its games at once. It only shows whether they're all
  locked: unlock one and the day's opens while the others stay locked.
- **Rule order** is a list the admin rearranges by dragging or with the arrows; "Default order" puts it back. An order saved before repeats left the list
  becomes today's default order if it was never changed, and otherwise keeps the admin's choices.
  Only rules that can matter in this season are listed, and only those are worked on (Mike, Dec 23): no even times with one time slot, no even
  venues with one, no bye rules when every team plays every week, no rematches when no pair meets twice, and no conflicts or requests when
  there are none. A hidden rule keeps its place in the order for when it matters again.
- A final week that repeats week 1 has no setting of its own (Mike, Dec 22): enter or import those games and lock them.
- **Team conflicts:** two teams that never play at the same time, unless they play each other: added here with **+ Conflict** (two boxes appear, and the pair saves once both
  are picked and focus leaves them, no Add button), or found
  from the players' own rules. For someone on two teams, or two people who can't play at once.
- **Schedule checker** (beside the games; a tab on a phone): grids of each team's games by time, venue, opponent and week. The week grid only shows when the counts differ (a bye, a missing or extra game).
- **The generator's settings save as they change**, with no games needed. **Save schedule** saves the
  games and locks. Someone else's newer schedule is never overwritten, and a schedule with
  results can't be replaced.

## Change a night (Mike, Dec 23)

For a night that can't be played, like snow. The season's **Change a night** page (a tile, and a link on Schedule):

- Pick the night, then one of: **another date**; **back a week**, where every later night on the same weekday moves too
  (Tuesdays to the next Tuesday, never to Thursday; skipped dates are jumped); **the end of the regular season**, the week
  after the last night on that weekday; or **cancel**. Playoff nights can only move or go back a week, with every later
  playoff night.
- When the regular season gets longer it asks whether the playoffs move too, ticked when they'd otherwise overlap.
- Games keep their times and places. Games with a score, or already cancelled, stay. It never lands on a night with games.
- **Tell the players:** a ready-made message the admin can edit, with a preview of the text and email. It goes once to
  each player on the teams affected and, if ticked, the refs, the way the season sends scorecards. It says how many it
  reached and how many have no contact info. The schedule link is left out while the season is private.
- `change_night` does it all in one transaction and refuses if the schedule changed meanwhile. In Settings, a night that
  moved keeps its week counted, and a moved night stays when the dates are saved again.

## Design decisions: algorithms

- **Pure and seeded.** Schedules, standings, brackets and scorecard rules live in `src/lib/games` with no database code.
  The same setup and seed give the same schedule, so a problem can be reproduced and tested.
- **Hard rules hold by construction**, so the search can't break them. Everything else is a ranked goal that's counted.
- **Strict order decides, a weighted sum searches.** Two schedules are compared rule by rule, and the first difference wins,
  so a lower rule never costs a higher one. Searching that way gets stuck, so a second pass anneals all the rules at once
  with each worth 1.3× the next, and keeps the best by strict order. The weights must stay steady when rules are added:
  adding two soft rules once made the top ones worse until the weights were lined up again.
- **Repeats are implicit and softest.** First no 3 weeks running at the same time, court or weekday, then the fewest 2. Both
  are needed: 6:30, 6:30, 6:30, 8:00 and 6:30, 6:30, 8:00, 8:00 both have two back-to-backs, but only the first has a team
  stuck three weeks. The kind whose even split ranks higher goes first.
- **Rematches:** at least half a round robin apart (rounded down), never less than 2 weeks, counting weeks lost to byes. A closer
  one counts for more the closer it is. Locked games can force one closer; the search then loosens as little as it can.
- **A search per kind of season:** `full-nights.ts` when 8 teams or fewer use every spot (past that it takes minutes to
  check round robins, so the general search in `season-solver.ts` does it, starting from any night that's all locked), `partial-nights.ts` when teams sit out,
  `multi-day.ts` for several game days a week. The best result by rule order wins.
- **Small seasons are solved, not searched** (`two-halves.ts`; Mike asked for better schedules over faster ones, Dec 22): 8 teams
  on 2 times × 2 courts over 10, 12 or 14 weeks. One 7-week round is small enough to list every way to play it with no 3-week
  runs, so the season is the best of all the pairs of halves that fit. With the first and last weeks locked that's proven the
  best possible, in seconds; otherwise those weeks are drawn at random, again and again. With team requests, or when no
  such season meets every rule, the usual searches run. A separate solver (CP-SAT) agrees on the best.
- **It runs in the admin's browser**, in a worker: no server cost or time limit. There's no effort to pick (Mike,
  Dec 23): a run's time comes from the season (`runSeconds`: about 2 seconds a game that isn't locked, 20 seconds to 6 minutes)
  and counts down on the page, the same for Generate and Improve. The best so far is always complete and valid, and the admin can stop at any point. It stops itself when the
  schedule is proven the best possible, or after a third of the time with nothing better, and says which. The third restarts at every
  gain. Among equally good schedules the exact search takes the one where the team with the
  most back-to-backs (times and courts together) has the fewest, then the one that shares each kind most evenly (Mike, Dec 23).
- **Mid-season** (Mike, Dec 22): the schedule can be generated again once games are played, to finish a half-made season or to
  replace every unplayed game. A game with a result (or postponed or cancelled) is locked for good: it can't be edited, moved or
  removed here, and `save_schedule` refuses to touch it, or to save if a result came in meanwhile. Generate leaves nights up to today
  alone; **Add game** can still use tonight (Mike, Dec 24), and says why when it can't add one; a game there without a score stays unless moved by hand,
  and a game can still be moved there by hand (a makeup nobody entered). The page and the server must agree on which games are
  played, or nothing is saved. Played games count toward matchups, byes, times, venues
  and home/away. The full search is used when the played games look like the start of one of its schedules; otherwise
  (rematches, gaps, teams sitting out) matchups are made night by night (`mid-season.ts`), then times and venues.
- **Swiss** (Mike, Dec 22), offered only mid-season: teams meet others near them in the standings, and nobody twice while someone
  is still unplayed. For the next 1 to 4 nights (later nights stay empty until generated with newer scores) or all that's left.
  Improve then moves only times and venues.
- The settings fold away when a run starts, so the schedule is what's on the screen; one press opens them again.
- **Quality is measured, not assumed.** Any change to rules or weights is compared before and after over several seeds, for 7,
  8 and 10 teams and for two days a week. Tests keep firm limits for what must hold and print targets for the rest.
- **Standings are never stored**; they're worked out from results, so a corrected score fixes everything.
- **Scores go through one database function**, which also moves teams on in brackets, all or nothing.
- **AI isn't used.** If tuning falls short, Mike's idea is to let Claude improve our schedule, checked by the same rules.

## Schedule engine (`src/lib/games`)

All pure, all tested (`npx vitest run`).

- **Schedule generator** (`season-solver.ts`): meets the league's scheduling rules one at a time, in priority order,
  after BVLA's playbook (`docs/bvla-scheduler/`). Default order: rematches well apart (at least half a round robin, byes included, after the
  first game, rounded down: 3 weeks with 8 teams; closer ones count as worse); byes shared evenly;
  a team's requested byes; no byes back to back; byes spread over the season (one per half or third) and as far apart
  as possible; even early/late and court splits; team conflicts (two teams never at the same time, unless they play each other); requests for a night (early or late); requests for the season. A rule
  never gives way to one ranked below it. Softest of all, and not on the admin's list: no 3 weeks running at the same time,
  on the same court or on the same day, then the fewest 2, in the order the admin ranked the even splits, then even home and away. Hard rules hold by construction: every team once a
  week, every pair once before any rematch, an optional locked week 1 lineup (from a few the admin gives) and a
  final week that mirrors it. Seeded, so the same setup gives the same schedule; `scheduleReport` gives each team's
  splits, streaks and patterns.
  - More than one game day in a calendar week (`multi-day.ts`): games per team per week come from the room (16 teams
    on 8 spots play once, 8 teams twice, never twice in a night), or from "Games per week for each team", which caps
    them. Each team's games split evenly over the weekdays. A same-time or same-court streak counts only weeks where
    all of a team's games shared it.
  - Locked games: the admin can lock any game (its week, time, court and home team) except in week 1 when it comes
    from lineups, or the mirrored final week (lock its week 1 game instead). Locks outrank every rule; if they can't
    all fit a round robin, the generator says so instead of returning a schedule.
  - Improve: given the schedule the admin has, the generator works from it and returns it unchanged unless it finds
    one better by rule order, so it can be run again and again (with a new seed each time). Full nights re-solve six
    weeks at a time with the rest held, then the courts over the season; then the general search starts from the
    best. The schedule to improve must keep the hard rules.
  - Full nights (every court at every time) also try `full-nights.ts`: each team's time pattern first (then other
    patterns exactly as good), then a round robin that fits it, then the best courts (found exactly) and home/away.
    Several searches per locked week 1 lineup, most of them on the lineup doing best (fewer, longer ones at lower
    effort). Locked games keep their teams' times, their pairing and their court. The better schedule wins.
  - Leagues with more teams than the courts and times hold (10 teams on 2 courts × 2 times: 4 games, 2 byes a week)
    use `partial-nights.ts`: each round robin cycle is an order of every pairing, filled four games to a week.
  - Bye rules are in `byes.ts`.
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
