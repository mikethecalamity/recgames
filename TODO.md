# RecGames to-do

Open work, roughly in order. The plan is `docs/handoff.md`; the product as built is `SPEC.md`.

## Set up (needs Mike)

- [ ] Connect the `recGames` Supabase project (Supabase MCP / GitHub integration) and apply the first migration.
      The project isn't visible to the Supabase connector yet.
- [ ] Vercel project (iad1) for this repo, with the env settings in `.env.example`.
- [ ] Buy the domain (`recgames.app` suggested).

## Schedule generator (`src/lib/games/season-solver.ts`)

Built: rules met one at a time in priority order, locked week 1 lineups, mirrored final week, exact splits, streaks,
kept-apart teams, team requests, a report like the verify script. Full nights use `full-nights.ts`.

- [ ] Match BVLA's Spring 2027 benchmark. Today (mean of 8 seeds, about 6 s): 0 three-week time streaks, about 23 time
      back-to-backs (CP-SAT: 20, floor 18), court streaks about 7 (CP-SAT: 0) and court back-to-backs about 38
      (CP-SAT: 28). Twice the effort: about 21.5 time back-to-backs and 5.6 court streaks, in about 10 s.
      Courts are now exact for a given time pattern and round robin, so what's left is choosing among time patterns:
      the best ones have no equally good neighbors to walk to, so courts only improve with more searches that reach
      the best time, or a search that weighs courts while it chooses times.
- [ ] Leagues where teams sit out every week (10 teams on 2 courts × 2 times): working: byes even, never back to back, one
      per half or third (byes rank above the splits). Still to do: fewer time and court streaks, locked week 1 lineups
      and a mirrored final week.
- [ ] Team conflicts for the solver: this season's `team_conflicts` plus the pairs `teamsKeptApart` finds from player
      conflict rules and rosters. In the app: "Team conflict" (LeagueLobster's "Coach Constraint"), explained as "These
      teams never play at the same time, unless they play each other."
- [ ] From code review: full nights without a locked week 1 keep a random week 1 (could be searched); a round robin
      check that hits its search budget counts as "no round robin" (could be "unknown").
- [ ] Bigger full nights are far too slow: 12 teams on 2 times � 3 courts over 22 weeks took 17 minutes (44 before
      the Dec 20 full-nights changes) at a quarter of the default effort. Likely the round robin searches (6 teams a
      time, budgets of 50,000 and 3,000,000 steps per check); exact courts also stop at 2 courts a time.
- [ ] Run the generator in a browser worker with a progress bar; let the admin pick effort (quick / thorough; twice
      the effort is worth about 1.5 fewer time back-to-backs on BVLA's setup).
- [ ] CSV export (and the LeagueLobster format during the switch).

## Phase 1 pages

- [ ] Sign up / log in / account (copy RecDraft's flows), site admin.
- [ ] Create a league; league settings (scorecard mode, tiebreakers, set format and scoring).
- [ ] Players, contacts, conflict rules, officials.
- [ ] Seasons: divisions, teams by hand or CSV (`parseTeamCsv`), rosters and captains.
- [ ] Import a past season (higher priority): its teams, schedule and results (from a CSV, and LeagueLobster's
      export), shown with standings and brackets like any season. Lets Mike see how a real season looks in RecGames
      before running the next one. Same shape as RecDraft's past season import: settings worked out from the file,
      "same team?" matching, then review.
- [ ] Venues, courts, time slots, nights and blackouts.
- [ ] Schedule builder: generate, drag to adjust, clash flags, save with `save_schedule`.
- [ ] Ref assignments and week overrides; texted ref scorecard (mockup in the handoff) with Twilio.
- [ ] Captain and player links and score entry (`decideEntry`).
- [ ] Standings, team pages, schedule, brackets, TV view, calendar feed per team.
- [ ] Playoffs: build brackets from standings (`buildBrackets` → `save_brackets`), seeds into the first round.
- [ ] Live updates: `/api/event-version` + broadcast listener, the RecDraft way (`PERFORMANCE.md`).
- [ ] Activity log page.

## Later

- [ ] Import teams and rosters from RecDraft.
- [ ] Captains see teammates' contacts per league privacy settings.
- [ ] Invited site admins (RecDraft's phone + code flow).
- [ ] Email the league or a team; alerts on the schedule; reminders and change notices.
- [ ] Reschedule requests between captains, approved by an admin.
- [ ] Custom pages, copy season, standalone tournaments.
- [ ] Analytics, like RecDraft's (`/<league>/analytics`, public, follows season privacy): from every finished or
      imported season, e.g. totals, team and player records, champions, head-to-head and set records.
