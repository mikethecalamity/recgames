# RecGames to-do

Open work, roughly in order. The plan is `docs/handoff.md`; the product as built is `SPEC.md` and `docs/spec/`.

## Order from here (Mike, Dec 21)

The season starts January 5, 2027, and its schedule is already made (Mike has it as a CSV).

1. [x] Season import, schedule builder (with games added by hand), scores, Referees, privacy settings, team pages and
       calendar feeds, CSV export (LeagueLobster's format too), scorecard sending.
2. Before January 5, Mike: import the 2027 teams, then weeks 1 and 14 with **Import schedule**; add the team conflict;
   **Generate** and save (the season must skip March 16). Add contacts, refs and who enters scores. Press **Send me a
   test**. Check the Twilio campaign covers RecGames' texts, admin dispute texts and STOP/START/HELP included
   (docs/scores.md). A real test night with one season on.
   Suggested next three (Dec 23): a full practice night on the live site, signed in, with **Scorecards** switched on
   (they're off for Spring 2027); day-before reminders and change notices; then registration with payment.
3. After: coaches (item 8), reminders and change notices, reschedule requests.
   **Team registration with payment** (Mike, Dec 23; high): needed by about March 2027, for another league's summer
   season that registers in March or April. See "Registration" below.
4. Not needed by January 5: matching the 2027 schedule with the generator. Target, measured from Mike's file: 0
   three-week streaks on time or court, 20 time and 28 court back-to-backs. About 70 s of restarts ties the times but
   leaves 3 court streaks and 40 court back-to-backs.

## Set up (needs Mike)

- [x] Connect the `recGames` Supabase project (Supabase MCP / GitHub integration) and apply the first migration.
- [x] Vercel project (iad1) for this repo, with the env settings in `.env.example`.
- [x] Buy the domain: www.recgames.app.

## Registration (Mike, Dec 23; high, ready by about March 2027)

What it has to do is in `docs/spec/registration.md`, with mockups at `/help/registration`.

- [ ] Someone registers a team for a season and pays online: a public sign-up page per season, opening and closing dates,
      a price, a team limit, and the team landing in the season once it's paid.
- [ ] Forms written as plain text, by hand or by AI, as `/help/registration` shows (the reader, `form-text.ts`, is built and tested).
      Mike to say what stays, from the mockups.
- [ ] Look into Tally (tally.so) for the registration forms, before building our own (Mike, Dec 26): whether it takes payments the way we
      need, and how a sign-up gets from there into RecGames.
      Found so far: Stripe payments go to the organizer's own account, cards only; free accounts may pay Tally 5% (its pages disagree);
      webhooks and conditions are free.
- [ ] Payments: Stripe is the suggestion (Shopify and Shop are for stores). Stripe Connect would pay each league into its
      own account, so RecGames never holds their money. Card details stay on Stripe's page. Check fees and rules when building.
- [ ] A switch to turn registration off, for a league or for the whole organization (Mike, Dec 26).
- [ ] Mike to decide: deposits, and free agents.

## Monetization (Mike, Dec 26: later)

- [ ] A cut of paid sign-ups. 2% of what the team pays is suggested, taken as Stripe's application fee, with nothing on free sign-ups.
      The organization picks whether it or the team pays the fees. A refund gives the cut back in proportion.
- [ ] **$8 per team per season** (Mike, Dec 26) for organizations that don't take payment through RecGames. Decide whether small or free
      leagues pay it, when it's billed (once the schedule is published is suggested), and what happens if it isn't paid: never hide a running
      season from its players.
- [ ] Before either one: the Terms, a page with the prices, and notice to organizations already here.

## Schedule generator (`src/lib/games/season-solver.ts`)

Built: rules met one at a time in priority order, locked week 1 lineups, mirrored final week, exact splits, streaks,
kept-apart teams, team requests, a report like the verify script. Full nights use `full-nights.ts`. Locked games, and improving a schedule the admin already has.

- [x] Match BVLA's Spring 2027 benchmark: `two-halves.ts` finds the best there is in about a second. Fewest time
      back-to-backs / court back-to-backs, with no 3-week runs and every split even, by weeks between rematches: 4 weeks
      34 / 24, 3 weeks (our rule) 26 / 34, 2 weeks 24 / 28, 1 week 20 / 28 (what CP-SAT found, with no rematch rule).
- [ ] Several workers at once for seasons too big to solve exactly.
- [ ] Improving leagues where teams sit out every week only runs a fresh search (kept if better); they could start
      from the schedule as it is, like the others.
- [ ] Leagues where teams sit out every week (10 teams on 2 courts × 2 times): working: byes even, never back to back, one
      per half or third (byes rank above the splits). Still to do: fewer time and court streaks, locked week 1 lineups
      and a mirrored final week.
- [x] Team conflicts for the solver: this season's `team_conflicts` plus the pairs `teamsKeptApart` finds from player
      conflict rules and rosters. In the app: "Team conflict" (LeagueLobster's "Coach Constraint"), explained as "These
      teams never play at the same time, unless they play each other."
- [ ] From code review: full nights without a locked week 1 keep a random week 1 (could be searched); a round robin
      check that hits its search budget counts as "no round robin" (could be "unknown").
- [x] Bigger full nights were far too slow (12 teams could take many minutes): past 8 teams the
      general search takes them, in seconds, and just as well.
- [x] Run the generator in a browser worker with a countdown worked out from the season (`runSeconds`); the admin locks games, and presses Improve as often as they like (a new seed each time).
- [x] At any time the admin can press "This is good" mid-run: the generator wraps up at once
      with a complete, valid schedule (every hard rule met), the best it has found so far, even if not every ranked rule
      is as good as it could get. Needs the search to keep its best complete schedule at all times and stop cleanly
      between moves.
- [x] CSV export (and the LeagueLobster format during the switch).

- [ ] 8-team seasons can still have a few cases of three weeks running on one court (about 6 in short tests with weeks 1
      and 14 locked).
- [ ] A team **must** play at a certain time on a certain date, on a certain weekday, or both (Mike, Dec 22; not needed
      now). A must, not a preference: nothing on the rule list outranks it, and the page says so when it can't fit.
- [ ] A page to enter team requests (byes, early or late, for one night or the season). The generator already follows them
      and they're on the rule list, but nothing in the app saves any yet. Build it with the item above.
- [ ] A park with no courts can't have its own usual ref.
- [ ] Not yet clicked through on the live site while signed in: most admin screens, the ref screens above all.

## Build list (Mike, Dec 25) — before everything below

0. [x] Keep Vercel's **Active CPU** low (Mike, Dec 25: the free plan's 4 hours a month, shared with RecDraft, ran out and the site went
       down). First the scorecard timer: the database checks whether anything could be due and only then calls the site. Then measure
       and fix the pages, feeds and prefetches that use the most.
1. [x] Scorecard, best-of games: no scores in the games that aren't needed. Once a team has won enough (2 in a best of 3), the boxes after
       that are locked and empty; they open again if an earlier score changes the result. "Play every set" formats keep all their boxes. The
       server refuses the extra ones too.
2. [x] Scorecard: a link to the season's public schedule, for captains and players as well as refs (a ref's own page is now **Score any game**).
       Not shown for a private season, where the page would be a 404.
3. [x] Scorecard: remove "from 5 minutes before it starts" (`src/app/s/[token]/link-games.tsx`). Scores still open 5 minutes early.

## Friday Dec 25 list (Mike, Dec 22) — do these first, then items 7–16 below

1. [x] Season Venues: remove "A park can have just one" from the time slots text.
2. [x] Season Playoffs page: make setting the playoff dates obvious (one or more dates per bracket) — check it shows
       and saves on the season page, not only the league template.
3. [x] Game days: Saturday wraps off the end; use short labels (S M T W T F S or Su Mo Tu We Th Fr Sa).
4. [x] Season dates: rename "First night" to "Start date".
5. [x] Logos: RecDraft's logo block (org → league → season, seasons can override), copied from RecDraft.
6. [x] Sponsors: RecDraft's sponsor block and how it carries down to seasons.
7. [x] Delete season: replace the big red button with RecDraft's trash-can control (as on its league page).
8. [x] Move "Fill playoff seeds" to the season dashboard.
9. [x] Time slots, venues and courts per game day: same as the season unless changed (rows with a `weekday` in
       `event_slots`, `event_venues`, `event_courts`; null = every day; a day with none of its own uses the season's).
   - [x] The schedule builder must read these per weekday when it's wired up. Playoff nights use the season's.
10. [x] Team CSV: no phone or email columns. Players link to the organization's players (fuzzy match, ask when unsure);
        players not found are added and flagged for updating (missing contact info warning on the season).
11. [x] Standings at the very top of the public schedule page. A standings setting (league default, season override)
        picks which columns show and their order (turn each on or off, drag or move to reorder): match wins, match
        losses, set wins, set losses, points for, points against, point differential, point %… Standings are already
        computed in `src/lib/games/standings.ts`.

## Next: organizations and RecDraft parity (decided Dec 20, see docs/handoff.md)

1. [x] Sport list fixes: alphabetical, one Volleyball, "Set win %" / "Match win %" names, ⓘ inside the add chips.
2. [x] Organizations: table, org admins (control every league in the org), players and contacts per organization,
       "Multiple leagues" setting and main league, addresses `/<org>/<season>` and `/<org>/<league>/<season>`, the
       "phone, email or both" rule per organization, creating an organization (with the texting acknowledgement),
       request access, home page with an organization search.
3. [x] Privacy: lock buttons on the org/league home and each season (RecDraft's), settings switches removed.
4. [x] Seasons on the league home: active and past (5 a page), archive by hand and a month after the end date, move
       back; "Import" disabled; the Seasons tab goes.
5. [x] Logos (organization → league → season) and sponsors, copied from RecDraft.
6. [x] Players: RecDraft's table, CSV import/export (RecDraft's columns), merge duplicates, photos, extra fields,
       history and season tags.
7. [x] Teams: name and division only; rosters from the organization's players with Captain/Player tags; divisions
       switch; team import of names and divisions.
8. [ ] Coaches: accounts added like admins, a league setting (off by default), a Coaches section on the team page,
       coaches see their team's contacts.
9. [x] Privacy, terms and texting pages from RecDraft. Before registering texting with the carriers: say on /sms that
       admins get dispute texts too (and how they agree), and set the STOP/START/HELP replies in Twilio.
10. [x] Scores (with the schedule pages): who enters is a multi-select (Refs, Coaches, Captains, All players); counts
        right away; the same role on the other team gets a review text; public disputes (name + corrected scores) go
        to admins by email and text to approve or deny. Scores can be entered or changed any time after the game, not
        only on game night (rescheduled games, mostly outdoors): the same link or login works until the season ends.
11. [x] Venues on the organization, inherited by its leagues and seasons: name, address, notes and zero or more courts. A game is at a court, or at a venue with no courts (a
        park). Parks need no special times: a park season just has one time slot. The scheduler plans by "places"
        (a court, or a court-less venue).
12. [x] Contact visibility: per role (captain, coach, player) pick who they see (nobody, their team, their team plus
        the others in that role, everyone in the season) and which fields (phone, email, both). League default with a
        season override. Public last names: full, initial or first name only. Starting settings: players see nobody;
        captains see their team and the other captains; coaches see their team and the other coaches; phone and
        email; public pages show last initials. Contacts show as soon as a player is on a roster, not when the season
        starts. Admins (org and league) see every contact in the organization: they'll add those players anyway.
13. [x] Adding a player to a roster by hand: ask "same person?" when a new name looks like an existing player, as the
        team import now does (`linkPlayer` in `src/lib/player-match.ts`).
14. [x] Settings parity: match RecDraft screen by screen. What's left is in docs/recdraft-parity.md.
15. [x] Import a season (next, after Dec 25; Mike, Dec 22). Like RecDraft (`/home/user/mikethecalamity/recdraft`
        `src/lib/season-import.ts` and `src/app/[league]/admin/seasons/import/`): read as much as possible from the CSVs,
        then ask only for what's missing (e.g. the season's name). Two files: a teams CSV (teams, divisions, rosters)
        and a schedule CSV (dates, times, venues/courts, teams, then scores, whose columns depend on the sport). Works
        for current seasons too (to try the app mid-season): an imported season whose end date has passed goes to
        Past seasons automatically (it can be unarchived).
    - [x] Seasons card like RecDraft's: "+ New season" next to "Active seasons", and one "+ Import season"
          above the box (Mike, Dec 23).
16. [ ] Season setup, next (Dec 22, see docs/season-setup.md): Playoffs editor and Fill playoff seeds are done; the
        public schedule page too. Still open:
    - [x] A game at a park with no courts doesn't record which park (`matches` has `court_id` only): add the venue to
          the game, for the schedule builder, the import and the public page.
    - [ ] Two brackets on the same night are placed separately and can overlap on courts.
    - [x] When the schedule builder is wired up, take dates from the season's saved nights (event_days: chosen weekdays,
          weeks and skipped dates), not `playDates`' start + every N days in `src/lib/games/schedule.ts`.
    - [x] Season, league and organization addresses can change, and old ones keep working (`docs/spec/accounts.md`, "Web addresses").
    - [ ] `saveVenue` doesn't return new court ids (the page reloads).
    - [ ] A playoff config saved straight through the database isn't shape-checked there; read it leniently.

Organization follow-ups:

- [ ] Last-owner checks (org and league admins) count then write: two owners demoting each other at once can leave
      none. Move the check into one database statement.
- [x] Officials rows (ids only) are readable for any public organization, even for a private league's refs.
- [x] Organization versions of the console actions (owners, add or remove) in `/system`.
- [ ] Sign-in activity log: `signIn` logs one `admin_login` per league-admin row only, not for org admins.
- [x] Refs show on public pages by first name (a last initial when two share one).

## Phase 1 pages

- [x] Sign up / log in / account (copy RecDraft's flows), site admin.
- [x] Create a league; league settings (scorecard mode, tiebreakers, set format and scoring).
- [x] Players, contacts, conflict rules, officials.
- [x] Seasons: teams by hand or CSV (`parseTeamCsv`), rosters and captains.
- [x] Import a past season (higher priority): its teams, schedule and results (from a CSV, and LeagueLobster's
      export), shown with standings and brackets like any season. Lets Mike see how a real season looks in RecGames
      before running the next one. Same shape as RecDraft's past season import: settings worked out from the file,
      "same team?" matching, then review.
- [x] Venues, courts, time slots, nights and blackouts.
- [x] Schedule builder: generate, drag to adjust, clash flags, save with `save_schedule`.
- [x] Ref assignments and week overrides; texted ref scorecard (mockup in the handoff) with Twilio.
- [x] Captain and player links and score entry (`decideEntry`).
- [x] Standings, team pages, schedule, brackets, calendar feed per team (playoff nights included).
- [ ] TV view, full screen.
- [x] Playoffs: build brackets from standings (`buildBrackets` → `save_brackets`), seeds into the first round.
- [x] Activity log page.
- [x] League logo, About block.
- [ ] "Also a player" for admins who play.
- [ ] From security review (low): make the site admin code's attempt count atomic; HMAC the code hash with a server
      secret; a site-wide cap on contact messages; sync `SITE_ADMIN_EMAILS` at login instead of on every check; send
      an invite even when the email already has an account (today it adds them at once and says so).
- [ ] From security review of seasons (low, admins only): caps on team/player counts and name lengths inside
      `import_teams` (the app caps the CSV, a direct call doesn't); fixed error strings instead of database text for
      import errors; a check on `leagues.sport` against the sport list.

## Later

- [ ] When an admin edits a week of a season under way, ask whether to tell people: captains only, coaches only or all
      players, with a box to include the refs (Mike, Dec 23). Change a night already sends to all players and refs.
- [ ] An "Other" sport (pick sets or one score).
- [ ] How many games a park can hold at once (a court count for court-less venues).
- [ ] Should a changed score send a fresh review text after it was already confirmed? (Default: yes, unless Mike says no.)
- [ ] Tournaments in a one-league organization: the admin home stays the league's dashboard and gains a Tournaments
      card, rather than becoming a list.
- [ ] Tournaments (shown as "coming soon" when creating under an organization).
- [ ] Import straight from RecDraft (Mike will add a player export to RecDraft; columns already match).
- [ ] Rethink who reviews a score when the other team has no one in the matching role.
- [ ] Coaches with two teams in a season: make those teams a team conflict automatically.
- [ ] Drafts under organizations (RecDraft's features), so players are shared across draft, league and tournament.

- [x] Captains see teammates' contacts per league privacy settings.
- [ ] Invited site admins (RecDraft's phone + code flow).
- [x] Email or text the league or a team (Send a message).
- [ ] Attendance: captains (and players) say who is in or out, from the personal link they already get, no login (Mike,
      Dec 23; waiting for his answer on how it should work). The match page then shows who's in and who's out.
- [ ] Refs and captains add the score by quarter or inning on their scorecards (admins do it on the match page now).
- [ ] Subs: a player filling in for one game, shown on the match page (Mike, Dec 23).
- [ ] Alerts on the schedule; reminders and change notices.
- [ ] Reschedule requests between captains, approved by an admin.
- [x] Custom pages, the menu over public pages, and an About block on the organization's homepage (Mike, Dec 23).
- [x] **Divisions** (Mike, Dec 24; `docs/spec/divisions.md`). Cross-league matches, below, can join the Swiss **Opponents** picker as "Another league".
- [ ] Scheduling once games have been played offers three choices (Mike, Dec 23): 1. **Schedule more matches**: today's scheduler, from here on. 2. **Schedule Swiss matches**: first confirm the seeding, the current standings or a new order, then pair by it. 3. **Schedule cross-league matches**: pick two leagues, a season of each, the date or dates, and the venues, any mix of
      both leagues' (games spread over all the ones picked). The games show in both seasons, with a label like the playoff
      games' but plain gray, not amber: "Cross-league match".
      To settle with Mike: whether they count in each league's standings; games per team, and pairing by standings (1st v 1st)
      or at random; whose match format and scoring when the leagues differ (the sport must be the same); byes when one league
      has more teams; no clash with either league's other games that night; only someone who runs both leagues can do it;
      what each side sees when the other season is private.
- [ ] Copy season, standalone tournaments.
- [ ] Analytics, like RecDraft's (`/<league>/analytics`, public, follows season privacy): from every finished or
      imported season, e.g. totals, team and player records, champions, head-to-head and set records.
- [ ] Scheduler tuning: reach the `aim` values in `season-basics.test.ts` (10 teams is weakest), then make them `must`. If tuning falls
      short, try Mike's idea: start from our schedule and let Claude (API key) improve it, checked by the same rules.
- [ ] More than one game day a week, for leagues with divisions: they still use the one-pass way, with no weekly counts,
      even split of days or "Games per week" setting.
