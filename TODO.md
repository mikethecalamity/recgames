# RecGames to-do

Open work, roughly in order. The plan is `docs/handoff.md`; the product as built is `SPEC.md`.

## Set up (needs Mike)

- [ ] Connect the `recGames` Supabase project (Supabase MCP / GitHub integration) and apply the first migration.
      The project isn't visible to the Supabase connector yet.
- [ ] Vercel project (iad1) for this repo, with the env settings in `.env.example`.
- [ ] Buy the domain (`recgames.app` suggested).

## Schedule generator to BVLA's rules (`docs/bvla-scheduler/`)

The current engine balances greedily. BVLA's playbook ranks the rules and meets them one at a time; the generator has
to match its Spring 2027 benchmark. Missing today:

- [ ] Rules in priority order, solved one at a time (lexicographic), as `events.schedule_rules`:
      hard → medium → soft → team requests. A rule lower down never breaks one above.
- [ ] Week 1 lineup locked (default or alternate layout), final week the exact mirror of week 1.
- [ ] Exact splits: every team half early and half on Court 1 (7/7 over 14 weeks).
- [ ] Streaks: no team in the same slot (or court) 3 weeks running; then fewest back-to-backs.
- [ ] Partial second round robin (12 weeks: 7 + 5 rematches).
- [ ] Kept-apart pair as a ranked soft rule (from player conflicts) rather than a fixed penalty.
- [ ] Team requests, softest of all: preferred bye weeks, preferred early or late (season or one night), by priority.
- [ ] Report like the verify script: each rule met or not, by team, and the league-wide totals.
- [ ] CSV export (and the LeagueLobster format during the switch).

## Phase 1 pages

- [ ] Sign up / log in / account (copy RecDraft's flows), site admin.
- [ ] Create a league; league settings (scorecard mode, tiebreakers, set format and scoring).
- [ ] Players, contacts, conflict rules, officials.
- [ ] Seasons: divisions, teams by hand or CSV (`parseTeamCsv`), rosters and captains.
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
