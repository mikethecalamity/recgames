# RecGames handoff

The plan RecGames started from (consolidated Dec 20, 2026 from the RecDraft sister-app handoff and three planning
chats), with the decisions made since at the top. Where a decision below differs from the plan, the decision wins.
`SPEC.md` describes the product as built; `TODO.md` holds open work.

## Decisions since the handoff (Dec 20, 2026)

| Question                                   | Decision                                                                                                                                                                                        |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared or separate database?               | **Separate Supabase project** (`recGames`). RecGames has its own leagues, players, teams and logins.                                                                                            |
| Teams from RecDraft                        | Not linked yet: teams come in **by hand or CSV**. An "Import from RecDraft" button comes later.                                                                                                 |
| Playoffs (Toilet Bowl, Finals) in Phase 1? | **Yes.** Linked brackets and a match length per bracket are in the first migration.                                                                                                             |
| BVLA only, or many leagues?                | **Many leagues, with divisions**, from day one. Tiebreaker order is a league setting a season can override.                                                                                     |
| Ref week overrides                         | **Swap refs only** (whole night, one court, or one match). The scorecard mode is set by the league and the season, not per week.                                                                |
| Scheduling rules                           | Follow BVLA's playbook (`docs/bvla-scheduler/`): ranked rules, met one at a time. Added: **preferred byes** and **preferred early/late games** from signups, the softest rules, never promised. |
| Domain                                     | Not bought yet (`recgames.app` suggested).                                                                                                                                                      |
| Live updates                               | None: RecGames is plain pages (Mike, Dec 20). Performance matters less than in RecDraft; see `PERFORMANCE.md`.                                                                                  |
| Agent team                                 | `CLAUDE.md`: RecDraft's kit plus frontend-dev, backend-dev and realtime-dev.                                                                                                                    |

## 1. What RecGames is

**RecGames** runs the season after the draft: venues and weeks, schedules, scores, standings and season-ending
playoffs. **RecDraft** picks the teams; **RecGames** plays them.

- **Name:** RecGames. Tagline: "Schedules, standings and brackets for rec leagues".
- **GitHub description:** "Schedules, standings and brackets for rec leagues. The sister app to RecDraft: draft the
  teams there, play the games here."
- **Repo topics:** `nextjs`, `supabase`, `sports`, `league-management`, `tournament-bracket`, `scheduling`.
- **Users:** league admins (seasons, venues, schedules, results), officials/refs (scores from a texted link),
  captains (schedule, scores, reschedule requests), players and the public (schedules, standings, brackets).
- **First real customer:** BVLA, a volleyball league currently run on LeagueLobster.

## 2. Priority and scope

**Leagues first. Standalone tournaments later**, designed so a tournament is "a new kind of event", not a rewrite.

### Phase 1: a full league season, draft to Finals

- **Teams:** by hand or CSV (RecDraft import later). Team names are kept per season.
- **Venues, courts, weeks and time slots**, plus blackout dates.
- **Schedule generator:** round robin (single or double), byes for odd counts, balance rules (home/away, early/late
  slot, courts, no rematch in back-to-back weeks). Admins drag games to adjust; the builder flags clashes.
- **Player conflict rule:** "these players can never play at the same time", a rule on players, read through rosters.
- **Set scoring:** volleyball sets and set points first. Single-score sports are one set.
- **Standings and tiebreakers:** set percentage, then head-to-head, then point percentage (BVLA's order). Tiebreaker
  order is a league setting.
- **Scorecards and refs** (2a).
- **Season-ending playoffs:** BVLA weeks 15 and 16 are the Toilet Bowl and the Finals: linked brackets (losers feed
  another bracket) and a match length per bracket (e.g. best of 3 vs best of 5).
- **Public pages:** league schedule, team pages, standings, brackets, TV view with full screen, calendar feed per team.
- **Right after Phase 1:** email to the whole league or one team; alerts posted on the schedule.

### Also on the list

- Custom pages (Rules, Champions history, Toilet Bowl write-up). Copy season.

### Later

- Standalone tournaments: pool play into brackets, seeding from standings or by hand, a day of matches, live bracket
  board on the venue TV. Same scorecard links.
- Game reminders and schedule-change notices by email and text.
- Reschedule requests between captains, approved by an admin.

### BVLA reference numbers

8 teams, 2 courts, 2 time slots → 4 games a night, every team plays every week. Double round robin = 14 games over
14 weeks, then weeks 15–16 playoffs.

## 2a. Scorecards, refs and overrides

### Who can enter scores (scorecard mode)

Set on the **league** as the default; each **season** can override it.

| Mode              | How it works                                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------------ |
| **Ref only**      | Each ref gets a texted scorecard link for their matches. Captains and players see results only.  |
| **Captains only** | Either captain enters; the other captain confirms.                                               |
| **All players**   | Anyone on either roster enters; first save from one team, confirmed by anyone on the other team. |

Admins can always enter or correct a score in any mode; every admin change goes to the activity log.

### Ref assignments and overrides

- Normal assignments per season, e.g. "Ref A on Court 1, Ref B on Court 2."
- A **week override** swaps a ref for a substitute (whole night, one court or one match).
- **Precedence:** match → week (on a court, then whole night) → season (on a court, then all courts).
- Refs need a record with a phone number even if they don't play; the number lives in the private contacts table.

### The texted ref scorecard

Mockup: https://claude.ai/artifact/H7W6793UzqpA3FXGBHr6SL (the scorecard page and the text the ref receives).

- One page per ref per night, from a texted link. One card per match, in match-time order.
- Each card: both team names (long names wrap; columns stay bottom-aligned above the score boxes), a row per set with
  a score box per team, and a **Save button per card**.
- Link: a token, only that night's matches, **expires at midnight**.

### Design choices that keep tournaments easy later

- Scorecards attach to matches, not league weeks.
- Refs and scorecard modes hang off a general **event** (a league season now, a tournament later).
- One bracket engine serves league playoffs and tournaments.
- Saving a match is one database function that writes the result and moves teams on in one transaction, with one
  "changed" message.

## 3. Stack and conventions

Same stack and versions as RecDraft, so code and fixes move between repos: Next.js 16.5 (App Router, TypeScript,
`cacheComponents`), React 19.3, Tailwind 4.3, Supabase (Postgres + RLS, Auth, Storage, Realtime broadcast only,
us-east-1), Vercel (iad1), Resend, Twilio, Vitest.

- `src/lib`: pure logic and server helpers; `src/components`: shared UI; pages under `src/app`.
- Supabase clients: session (RLS), public (anonymous, cache-safe), admin (secret key, server only); 10 s timeouts.
- Read Next.js 16's docs in `node_modules/next/dist/docs/` before using an API.
- Code tolerates a missing column or function until its migration lands (`PGRST204` / `PGRST202`).
- `TODO.md` = open work; `SPEC.md` = product as it is; `PERFORMANCE.md` = live-load rules.
- Checks before every push: prettier (`--print-width 140`), typecheck, lint, vitest, `npm run db:test` for migrations,
  and a full `next build` for larger changes.

## 4. Look and feel

RecDraft's design system: plain Tailwind, neutral grays, one emerald accent, phone first (test at 380px), dark mode,
outline icons. Chips, sheets, steppers and pills over dropdowns; autosave by default (the ref scorecard's Save per
match is the deliberate exception); Undo bars instead of "Are you sure?". Short sentence-case labels, no "please" or
"successfully", made-up names in examples, tests and docs, and contact info never shown to the public.

## 5. Data, security and performance

- Roles: site admin, league owner/admin, official (texted link, one night), captain (`/c/<token>`), player (per
  mode), public. A captain or ref link never signs anyone into an admin account.
- RLS on every table; reads check one rule per row; admin rules cover writes only. Index every foreign key used in
  joins or filters. Multi-row changes go through one database function.
- Secrets only in Vercel env settings. Phone and email live in a separate contacts table, never public.
- Live pages: one "changed" broadcast per transaction → shared cached version check → reload only when behind. No
  polling, no `postgres_changes`. See `PERFORMANCE.md`.
- Don't run real events on the Free plan. Load-test a game night before real use; never push during an event.

## 6. How changes ship

- A clear commit message (what changed for users, then why); every push to `main` deploys.
- After each push: confirm the deploy, check runtime errors, load the changed pages.
- Try every database change on a throwaway database first (`npm run db:test`), then ship it as a migration.
- Never push during a game night or demo. Mock-ups first for anything visual; offer choices as lettered options.

## 7. Launch checklist

- [x] Pick the working name → **RecGames**
- [x] Shared vs separate database → **separate project**
- [x] Phase 1 schema with RLS and indexes (`supabase/migrations/20261220000000_initial_schema.sql`)
- [x] Generator, balance rules, tiebreakers and bracket logic in `src/lib/games` with tests
- [ ] Buy the domain (`recgames.app` suggested)
- [ ] Vercel project (iad1) linked to the RecGames Supabase project; apply the first migration
- [ ] Schedule generator to the BVLA playbook's rules and benchmark
- [ ] Admin pages, public pages, ref scorecard page + Twilio texting
- [x] ~~Live updates the RecDraft way~~ (not needed: plain pages)
- [ ] Supabase on Pro: Micro at rest, Small for busy nights
- [ ] Load test a game night before real use
- [ ] Privacy page and terms for RecGames
