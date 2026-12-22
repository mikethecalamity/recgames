# RecGames: product spec

Schedules, standings and brackets for rec leagues. The sister app to RecDraft: draft the teams there, play the games
here. Built first for BVLA (volleyball), for any league from the start.

This describes RecGames as it is. Open work is in `TODO.md`; the original plan and the decisions since are in
`docs/handoff.md`.

## Status

The stack, the season engine (pure functions with tests, including the schedule generator), the database, accounts,
the site admin console, organizations and league admin, seasons, divisions, teams and rosters. No schedule
builder yet. RecGames is plain pages: no live
updates.

## Accounts and admin (ported from RecDraft)

- **Sign in:** password or emailed login link, forgot password, request access (no open sign-up), `/account` (name,
  email, password, delete). Email changes, password changes and deleting the account need the current password or a
  recent login link. Invites and site admin access count only for a confirmed email.
- **Site admins:** everyone in `SITE_ADMIN_EMAILS`, plus people invited from the console, who give a phone number and
  enter an emailed code after each login (good for 24 hours). Site admins act as owners of every league, and opening
  a league that isn't theirs is logged.
- **Site admin console** (`/system`): league and account counts, email and texting status, the contact inbox, leagues
  (owners, add or remove owners), accounts, site admins and their log. Who may create organizations: site admins
  and anyone approved from a request; each approval is good for one organization.
- **Organizations** (`docs/organizations.md`): every league belongs to an organization. Org admins run all its
  leagues and its players; league admins run only their league. "Multiple leagues" off means one main league whose
  seasons live at `/<org>/<season>`; on, leagues live at `/<org>/<league>/<season>`. Players and contacts belong to
  the organization, with a "phone, email or both" rule.
- **Your organizations** (`/admin`): the organizations and leagues you run, creating an organization (approved
  creators, with the texting acknowledgement) at `/admin/new`, or requesting access. The home page searches public
  organizations.
- **Organization admin** (`/<org>/admin`): settings, admins, leagues (with multiple leagues) and players.
- **League admin** (`/<org>/admin/leagues/<league>`): settings (name, homepage, private, sport, time zone, who enters scores,
  tiebreaker order, match format, volleyball scoring), and admins: owners and admins, email invites, at least one owner
  always. Owners manage admins. Changes go to the activity log.
- **Public pages** (`/<org>`, `/<org>/<x>`, `/<org>/<league>/<season>`): private organizations and leagues show as
  not found to anyone but their admins.
- **Scores** (design in `docs/scores.md`):
  - A season's Scores page for admins: enter, clear, forfeit, cancel or postpone any game, approve or deny disputes,
    and copy, email or turn off captains' and players' links.
  - Personal link pages (`/s/<token>`) for captains, players and refs: check and confirm a score, enter their games,
    "That's not right". No sign-in; never cached or indexed; a turned-off link stays off.
  - "Not right?" on finished games on a public, unarchived season's schedule (not on the bracket drawing): name, note
    and the right score, sent to admins. Limited per visitor and per game.

## Hierarchy

```
Organization      ("multiple leagues", phone/email rule, private)
 ├─ Player        (+ private contacts; + conflict rules "never at the same time")
 │   └─ Official  (a ref; non-playing refs are players who aren't on a team)
League            (sport, time zone, privacy, who enters scores, tiebreaker order, set format and scoring)
 ├─ Venue ─ Court (zero or more; a park has none)
 └─ Season ─ Division, Team ─ roster (captain flag)
     └─ Event     (what's played; a season has one, tournaments later have none)
         ├─ Time slots, courts used, nights (with blackouts, playoff nights)
         ├─ Scheduling rules (schedule_rules), team requests (preferred byes, early/late), team conflicts
         ├─ Matches ─ sets
         ├─ Brackets (linked through match feed pointers; best of N per bracket)
         ├─ Ref assignments (season, court, night, match)
         └─ Links (captain, player, ref)
```

## Season engine (`src/lib/games`)

All pure, all tested (`npx vitest run`).

- **Schedule generator** (`season-solver.ts`): meets the league's scheduling rules one at a time, in priority order,
  after BVLA's playbook (`docs/bvla-scheduler/`). Default order: rematches well apart (at least half a round robin, byes included, after the
  first game: 4 weeks with 8 teams; closer ones count as worse); byes shared evenly
  and never back to back; a team's requested byes; byes spread over the season (one per half or third) and as far apart
  as possible; even early/late and court splits; team conflicts (two teams never at the same time, unless they play each other); time streaks, then time back-to-backs; court
  streaks, then court back-to-backs; home/away; requests for a night (early or late); requests for the season. A rule
  never gives way to one ranked below it. Hard rules hold by construction: every team once a
  week, every pair once before any rematch, an optional locked week 1 lineup (from a few the admin gives) and a
  final week that mirrors it. Seeded, so the same setup gives the same schedule; `scheduleReport` gives each team's
  splits, streaks and patterns.
  - More than one game day in a calendar week (`multi-day.ts`): games per team per week come from the room (16 teams
    on 8 spots play once, 8 teams twice, never twice in a night), or from "Games per week for each team", which caps
    them. Each team's games split evenly over the weekdays. A same-time or same-court streak counts only weeks where
    all of a team's games shared it. Leagues with divisions don't have this yet.
  - Effort: low, medium, high, extra high or max (the default). Each step down does about half the work; low and
    medium are quick drafts that can miss a time rule.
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
- **Sets** (`sets.ts`): fixed sets (every set counts: BVLA's regular season) or best of N (playoffs). Ties in a set
  only where the league allows draws. Volleyball scoring (to 25, last set to 15, win by 2) gives warnings, not errors.
  Forfeits count as every set needed, no points.
- **Standings** (`standings.ts`): the league's ordered tiebreakers from set %, match record, head-to-head, point %,
  point difference, sets won. Head-to-head is set % in the games among the teams still tied; when a tiebreaker splits a
  group, each smaller group starts over from the first tiebreaker. Teams level on everything share a rank. Standings are
  worked out from results each time, never stored.
- **Brackets** (`brackets.ts`): single elimination (optional third-place game) and double elimination (optional reset
  final), standard seeding with byes for the top seeds, linked brackets (entrants can be another bracket's round losers,
  e.g. the Toilet Bowl), a whole bracket's winner or runner-up as another bracket's seed (the Toilet Bowl winner as the
  Finals' 4th seed), a match length per bracket, and the feed pointers the database follows.
- **Scores** (`scorecard.ts`, design in `docs/scores.md`): who enters scores (refs, coaches, captains, all players;
  league default, season override); the ref for a match: a season default per court ("Ref A on Court 1") or for the
  whole night, overridden for one night (on a court or all courts) or one match (match → night on a court → night →
  season on a court → season; "no ref" can override); who may enter, confirm or dispute a score, and who is asked to
  check one. `src/lib/scores.ts` applies these to saves, disputes, personal links and emails. Admins have a Scores
  page per season. The link page's states and order are in `link-page.ts`.
- **Links** (`links.ts`): 24-character tokens. Personal links last until the season is archived or they're turned off.
- **Team import** (`team-import.ts`): one row per player (Team, First name, Last name, Email, Phone, Captain,
  Division); explains every problem by line.

## Database (`supabase/migrations`)

- Privacy settings (organization; a league may follow or override each, nothing per season): captains see phone,
  email or both (default both); captains see all players, or their own team plus the other captains (default); public
  pages show last names or last initials (default: initials, for anyone who isn't a league admin or captain). Captains
  see contacts on their personal link as soon as people are on a roster; player and ref links never do. The public and
  signed-in strangers can't read player rows at all: names come from `public_roster`.
- RLS on every table. The public reads public leagues and seasons; private ones are admins only. Contact info,
  conflict rules, team requests, links and the activity log are admins only.
- `save_schedule`, `save_brackets` and `save_match_result` each do their work in one transaction. Results can't be
  changed by plain updates, even by admins. `save_match_result` totals the sets, decides the winner, moves teams on
  in brackets (or back, when a result is corrected before the next game starts), turns the reset final on or off, and
  logs admin changes.
- Captain, player and ref links are checked on the server, which then calls `save_match_result` with the secret key;
  for those saves the database checks again under the match lock. Disputes (`score_disputes`) are decided by
  `decide_dispute`.
- Every change to matches, sets, nights, brackets, ref assignments, teams and events sends one "changed" message per
  transaction on topic `event:<id>`.
- `npm run db:test` applies the migrations to a throwaway local Postgres and runs `supabase/test/*.test.sql`.
