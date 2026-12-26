# RecGames: product spec

Seasons, schedules, standings, brackets and scores for rec leagues, live at www.recgames.app. Built first for BVLA
(volleyball, a one-league organization whose 2027 Spring season starts January 5, 2027), for any league from the start.

This describes RecGames as it is, with the rules Mike has set. Open work is in `TODO.md`. More detail:
`docs/organizations.md`, `docs/season-setup.md` (dates, venues, playoffs), `docs/scores.md` (scores, links, scorecards,
refs), `docs/recdraft-parity.md`; the original plan is `docs/handoff.md`.

## Where to look

This page has the main rules. Everything else is by topic, one file each. Read the ones your work touches.

| File                        | What's in it                                                                                                |
| --------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `docs/spec/design.md`       | Read before building or changing any screen.                                                                |
| `docs/spec/accounts.md`     | Signing in, the site console, organization and league admin, privacy, web addresses, logos.                 |
| `docs/spec/seasons.md`      | Creating, copying, archiving and deleting seasons; teams; the match format.                                 |
| `docs/spec/divisions.md`    | Everything about splitting a season: settings, standings, schedule, playoffs and imports.                   |
| `docs/spec/schedule.md`     | The schedule page, the generator and its rules, Swiss, and moving a night.                                  |
| `docs/spec/playoffs.md`     | Brackets, seeds, dates and moving games.                                                                    |
| `docs/spec/scorecards.md`   | Who enters scores and how, refs, texts and emails. The design in detail is `docs/scores.md`.                |
| `docs/spec/public-pages.md` | What visitors see: organization, season, team and match pages, standings, calendars, custom pages and help. |
| `docs/spec/registration.md` | Team sign-ups and payment: planned, not built.                                                              |
| `docs/spec/imports.md`      | Bringing in seasons and teams. The file formats are in `docs/season-import.md`.                             |
| `docs/spec/database.md`     | How things relate, who may read what, and the database functions.                                           |

A new decision goes in its topic's file, with who and when: "(Mike, Dec 24)". It goes here only if it applies everywhere.
Each rule is written once; other files point to it.

## Status

Live: accounts, the site admin console, organizations and leagues, players, seasons, teams, venues, playoffs, the schedule
builder and generator, public season and team pages, scores with disputes, refs, automatic scorecards, season import and
schedule export. Pages don't update live. Not built: coaches, reminders and change notices, reschedule requests,
analytics, TV view, tournaments, import from RecDraft.

A scorecard text to a real ref arrived on Dec 23, 15 minutes before the game. Never tried for real yet: a scorecard email to a real
person. A score saved from a ref's link worked on Dec 26 with the real app and a local database, not yet by a real ref.

## Decisions to keep

- **Contact info is never public.** Captain, player and ref links never sign anyone in. Private organizations, leagues
  and seasons show as not found to the public. The Supabase secret key stays on the server.
- **Made-up names only** in code, tests, examples and docs: no real teams, players, refs or venues. Example venue:
  Riverside Park ("RP").
- **Mike imports BVLA's real seasons himself.** Never import, change or delete them for him.
- **Plain words** on every page: short labels, no jargon. Settings save as you go; the schedule's games have a Save button.
- **"Venue", never "court"** (Mike, Dec 22: a court is one sport's word). A game's venue is one label everywhere, built from the
  venue's nickname and its place: "RP Court 1" (`venue-label.ts`). The CSV export has one Venue column with it, and imports read
  that or separate columns. On the Venues page each venue lists its **places to play**, named freely (Court 1, Field 2, Rink A).
  LeagueLobster's file keeps the place alone, to match the names there. The code and database still say `courts`.
- **Schedule order:** every team plays every other once before any rematch, and rematches come at least half a round
  robin later, counting bye weeks and rounding down (3 weeks with 8 teams, 5 with 10 teams on 2 courts × 2 times; Mike, Dec 22:
  rounding up cost too many same-time weeks in a row).
- **Repeats, then home/away, are the softest rules**, never on the admin's list and never outranking anything on it. In order:
  no 3 weeks running at the same time, none on the same court, the fewest 2 at the same time, the fewest 2 on the same court,
  then even home and away (Mike, Dec 22). With several game days a week, the weekday comes before the time, and the time before the
  court. Team conflicts stay on the list.
- **The generator isn't needed for January 5.** The 2027 plan: import the teams, import weeks 1 and 14 (they come in
  locked; week 14 is week 1 flipped), add the one team conflict, then generate the rest.
- **Past seasons keep their logo and sponsors** when the league's or organization's change.
- **Fewer deployments:** group finished work into one or two pushes a day. Vercel's free plan holds 10 GB of
  deployments across all projects and deletes the oldest past that, which is fine: any version can be rebuilt from Git.

## RecDraft is the model

RecDraft (`mikethecalamity/recdraft`) is Mike's draft app, already used and vetted by leagues. RecGames should feel like the
same product: same screens, words, components and behavior. RecGames is still a site in its own right: its pages don't call it
RecDraft's sister app or talk about drafting.

- **Look there first.** Before building a screen or component, find RecDraft's and copy it, then change only what
  games need. Build something new only when RecDraft has nothing like it. When a screen works differently in the two,
  RecDraft's way is right unless this spec or Mike says otherwise.
- **Copied, not shared.** The two are separate repositories with no common package, and the same stack and versions, so
  code moves between them by copying. A fix to a copied file is worth making in both.
- **Components from RecDraft** (`src/components`):
  - Unchanged: icon, picker-sheet, password-input, photo-cropper, reload-notice, scroll-row, sponsor-strip, stepper, tip, trophy, undo-later.
  - Lightly changed: `ui.tsx` (Page, Card, Field, Input, Select, Switch, Checkbox, Radio), autosave, segmented,
    form, pager, photo-zoom, theme-toggle, site-footer, legal, wordmark, update-watcher.
  - RecGames' own: address-input, file-box, logo, privacy-settings, set-boxes, chip-class.
- **Also from RecDraft** (`src/lib`): accounts, sign-in and invites, site admin and its console, contact form, email and
  texting, players (table, CSV, merge, photos, name matching), logos and sponsors, lock buttons, activity log, season
  import's shape, privacy, terms and texting pages.
- **Different on purpose:** organizations sit above leagues, no live updates (except a ref's page on a playoff night), more than one sport, and everything about
  games.
- **Coming from RecDraft later:** its analytics, "copy season", and importing a drafted season's teams.
- What still differs, screen by screen: `docs/recdraft-parity.md`.

## Working on it

- A push to `main` deploys to Vercel, and Supabase's GitHub integration applies new migrations a minute or two later. A
  new migration's number must be later than the last one's. Work goes in tested batches, then Mike gets a short test list.
- Before a push: typecheck, lint, tests, `npm run db:test` and a build, all passing. After: the deployment is ready, the
  migration is applied and there are no new runtime errors.
- Run one test file with `npx vitest run --dir src <file>`; without `--dir src`, copies in agent worktrees run too.
- Mike does these in dashboards: Vercel and Supabase settings, email templates (`supabase/email-templates`), Twilio.
- Scheduled scorecards: Supabase checks every minute and calls the site only when one could be due (`docs/scores.md`,
  Scheduler). Secrets live only in Vercel and Supabase Vault, never in the repository.
