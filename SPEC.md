# RecGames: product spec

Seasons, schedules, standings, brackets and scores for rec leagues, live at www.recgames.app. Built first for BVLA
(volleyball, a one-league organization whose 2027 Spring season starts January 5, 2027), for any league from the start.

This describes RecGames as it is, with the rules Mike has set. Open work is in `TODO.md`. More detail:
`docs/organizations.md`, `docs/season-setup.md` (dates, venues, playoffs), `docs/scores.md` (scores, links, scorecards,
refs), `docs/recdraft-parity.md`; the original plan is `docs/handoff.md`.

## Status

Live: accounts, the site admin console, organizations and leagues, players, seasons, teams, venues, playoffs, the schedule
builder and generator, public season and team pages, scores with disputes, refs, automatic scorecards, season import and
schedule export. Pages don't update live. Not built: coaches, reminders and change notices, reschedule requests,
analytics, TV view, tournaments, import from RecDraft.

A scorecard text to a real ref arrived on Dec 23, 15 minutes before the game. Never tried for real yet: a scorecard email to a real
person, and saving a score from the current link page.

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
  - Unchanged: chip-group, form, pager, password-input, photo-cropper, photo-zoom, picker-sheet, range-slider,
    reload-notice, scroll-row, sponsor-strip, stepper, tip, trophy, undo-later, fullscreen-button.
  - Lightly changed: `ui.tsx` (Page, Card, Field, Input, Select, Switch, Checkbox, Radio), autosave, segmented,
    undo-toast, theme-toggle, site-footer, legal, wordmark, update-watcher.
  - RecGames' own: address-input, file-box, logo, privacy-settings, set-boxes, chip-class.
- **Also from RecDraft** (`src/lib`): accounts, sign-in and invites, site admin and its console, contact form, email and
  texting, players (table, CSV, merge, photos, name matching), logos and sponsors, lock buttons, activity log, season
  import's shape, privacy, terms and texting pages.
- **Different on purpose:** organizations sit above leagues, no live updates (except a ref's page on a playoff night), more than one sport, and everything about
  games.
- **Coming from RecDraft later:** its analytics, "copy season", and importing a drafted season's teams.
- What still differs, screen by screen: `docs/recdraft-parity.md`.

## Design decisions: screens

- **Light and dark:** a sun and a moon in the footer, as in RecDraft; follows the device until one is picked (Mike, Dec 23).
- **Phone first**, checked at 380px, with dark mode. Plain Tailwind, neutral grays, one emerald accent; amber means "needs a
  look", red is for errors and deleting.
- **Dashboards are tiles.** No tab bars on admin screens; a back link goes up. Each tile sums up what's inside and flags
  what needs fixing.
- **Say little.** One short line of help, only where it's needed; longer explanations go behind an ⓘ tip. Say what to
  do next, not how it works inside.
- **Settings save as you go**, with a "Saved" note. The schedule's games don't: a wrong move there touches everyone's
  season, so it has Save and Discard, and a warning before leaving with unsaved changes.
- **Undo rather than "Are you sure?"** where a delete can wait (RecDraft's trash can with Undo).
- **Chips** for a few short choices, dropdowns for many, side by side when they fit. Weekdays are two letters, in one row.
- **Inherit until changed:** organization → league → season. A season shows the league's value and a way back to it.
- **Buttons in a list stay in the same place on every row**; long names wrap instead. A game's lock is just an icon: green 🔒 or
  outlined 🔓.
- **Two things to compare sit side by side** on desktop and become tabs on a phone: games and checker, schedule and
  standings.
- **Teams are listed alphabetically** everywhere; standings go by rank.
- **Ask, don't guess:** imports match names loosely, ask about anything unsure, and show a preview before saving. Every
  question is a row of one layout (`match-row.tsx`: stacked on a phone, two columns past it), and players matched by exact
  name fold into one line (Mike, Dec 23).
- **Show problems, don't block:** the checker and flags warn; only impossible schedules (a team or court booked twice)
  are errors. When every game in a clash is locked, the warning says so and to unlock one and press **Improve**; if any of
  them is unlocked it says nothing extra, since Improve can move that one (Mike, Dec 22).
- **Byes** (Mike, Dec 23): each week of the public schedule ends with "Bye: Team 1, Team 2", the teams without a game that
  week. Not in the playoffs or on a week off.
- **Brackets** look like LeagueLobster's: game cards with court and time, score boxes with the winner in green, the
  loser struck through, and placeholders ("1st seed", "Winner of game 3") until teams are known.
- Every button, and links and file pickers that look like one, flashes a green ring and sinks in when pressed (`globals.css`,
  one rule for the whole site; Mike, Dec 22 and 23), and buzzes the phone (`press-buzz.tsx`; Mike, Dec 23). Android only: iPhones don't let
  websites buzz.

- **Lists with an order** (Mike, Dec 23; `sortable.tsx`): drag them, or use the arrows. With a mouse it's immediate; on a phone, hold for
  0.3 s until it buzzes (iPhones don't buzz), like RecDraft's queue. Tiebreakers, standings columns, the scheduler's rule order, custom
  pages, sponsors and venues.
- **Settings that follow the level above** (Mike, Dec 23) can always go back to it: "Same as the league" on a season (scorecards,
  standings, columns, match format, playoffs, logo, sponsors), "Same as the organization" on a league (privacy, logo, sponsors). Two are
  a season's own copy, made when it starts, so later changes on the league don't reach them: its venues ("Same as the league" copies
  them again) and the Scorecards on/off switch.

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

## Accounts and admin (ported from RecDraft)

- **Sign in:** password or emailed login link, forgot password, request access (no open sign-up), `/account` (name,
  email, password, delete). Email changes, password changes and deleting the account need the current password or a
  recent login link. Invites and site admin access count only for a confirmed email.
  An invite (organization, league, site admin, or approval to start one) opens **Create your account**: name and password together,
  then on to what they were invited to. So does a second invite or login link to someone who never finished (no name saved); a finished
  account goes straight there. A reset link opens the Account page to choose a new password.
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
- **One league or several** (Mike, Dec 23): turning on Multiple leagues asks what the league the organization already has is
  called, and gives it its own address, so no league stands for the organization ("Main" is gone). Old season links are sent
  on. Every league has a trash can with Undo, for organization admins: not the last league, nor one with past seasons or
  results. With one league left, the switch goes off again and that league takes the organization's address.
- **Your organizations** (`/admin`): the organizations and leagues you run, creating an organization (approved
  creators, with the texting acknowledgement) at `/admin/new`, or requesting access. The home page searches public
  organizations.
- **Organization admin** (`/<org>/admin`): settings, admins, leagues (with multiple leagues) and players.
- **Dashboard order** (Mike, Dec 23): the organization and league dashboards follow the season's: admins, settings, venues,
  referees, players, playoffs, and activity last.
- **Social media** (Mike, Dec 23): Facebook, Instagram and TikTok handles in Organization settings (a pasted link works too). Their logos
  show at the bottom of every public page of the organization and open its page there in a new tab; one left empty isn't shown.
- **Changing the match format** mid-season (Mike, Dec 24): regular games without a score take the new one; scored games keep theirs. When
  games were already scored another way it asks first. It can't go below the number of sets a game was scored with. A league's change
  reaches the seasons that follow it, not archived ones.
- **Missing-score reminder** (Mike, Dec 23): one text or email a night to whoever still has scores to enter, 18 hours after their last
  game unless the league or season picks another time (`docs/scores.md`).
- **Leagues without refs** (Mike, Dec 23): **This league has refs** in League settings. Off hides the Referees screens, the Refs scorecard
  choice, **Change ref** and ref names everywhere in the league and its seasons, and nothing is sent to refs. Who refs what is kept for
  turning it back on. If only refs entered scores, captains do.
- **Hidden venues** (Mike, Dec 23): the eye on a venue stops new leagues, seasons and templates from picking it. It stays where it's already
  picked ("hidden" beside it), and imports still match it.
- **Past seasons** show 5 a page with a menu for more, like RecDraft. On the public homepage beside an About (desktop), they start with as
  many as reach the bottom of it (Mike, Dec 23).
- **New league** is only the form; the leagues themselves are listed on the organization's dashboard (Mike, Dec 23).
- **Time slots:** changing a slot's time asks, then moves its unplayed games to the new time (Mike, Dec 23); one with a result keeps the
  time it was played at. A new season with an end date works out its weeks from it when the game days are picked.
- **Deleting a season** (Mike, Dec 23): the trash can on a past season asks for its name, then erases its scores too, after the Undo bar.
  An active season with results can't be deleted; archive it first.
- **Deleting a league** deletes its links too, old ones included, so other leagues can use those addresses (Mike, Dec 23).
- **Activity in blocks** (Mike, Dec 23): one person's settings changes, or the same thing done again, with under 30 minutes
  between are one block ("changed the settings"), and **What changed** lists them.
- **League admin** (`/<org>/admin/leagues/<league>`): settings (name, homepage, private, sport, time zone, who enters scores,
  tiebreaker order, match format, volleyball scoring), and admins: owners and admins, email invites, at least one owner
  always. Owners manage admins. Changes go to the activity log.
- **Public pages** (`/<org>`, `/<org>/<x>`, `/<org>/<league>/<season>`): private organizations and leagues show as
  not found to anyone but their admins. With several leagues, the organization's homepage shows each active league and
  season as one block, then the leagues; past seasons are on each league's page (Mike, Dec 23). The lists show admins only
  what the public sees: private leagues and seasons aren't on them, but open from the dashboard. An active season has a red
  **IN SEASON** badge from its start date to its end date, and a gray **UPCOMING** one before. The logo is big and washed
  out behind every public page (Mike, Dec 23).
- **Custom pages** (`/<org>/pages/<page>`, Mike, Dec 23): a title and one block of text, Markdown or HTML. Organization admins write
  them under Pages, with an **About** block for the homepage (above the seasons; on desktop, on the left half with the seasons on the right), in a pop-out with Write and Preview. Public pages
  have a menu on top: Home, the season while there's an active one (public, not archived; Mike, Dec 23), then the pages in the admin's order; the
  pages under one show in a second row when it's open. The season is **Standings** and **Schedule** on a phone, where those are tabs, and
  one **Season** from 1024px, where its page shows both side by side (Mike, Dec 23). With several leagues it says **Leagues**, and the row under it lists every active
  season as "League · Season" (Mike, Dec 24). With several active seasons it opens the newest and
  lists them all in the second row. No menu without an active season or a page. The menu stays on top while the page scrolls; the open page
  is underlined in green, and the page it's under is only bold (Mike, Dec 23). A page's address never changes. `rich-text.ts` cleans
  the HTML each time it's shown: no scripts or forms, embeds only from YouTube and Google, and pictures
  only from other sites (one on ours could act as the visitor; email sign-in links also refuse to load as a picture). HTML with its own `<style>` keeps its design, sealed in a box: it can't
  restyle or cover the site, and the site's styles don't reach it; without one it gets the site's look, plus any
  inline styles (Mike, Dec 23).
  **Markdown** (Mike, Dec 23) has no selector: `text-kind.ts` tells from what's typed. Layout tags make it HTML, Markdown's marks make
  it Markdown, and a line starting with `#` wins over tags, so a Markdown page can hold an embed. The editor shows which, with its
  symbol (`</>`, `M↓`, `Aa`). `markdown.ts` turns it into HTML, which is cleaned like any other.
  `<template data-sheet="published Google Sheet link">` repeats what's inside it once per row (Mike, Dec 23): `{{Column}}`
  puts in that row's value as text, and an element with `data-if="Column"` is left out when the cell is empty. `data-if-empty="Column"` is the
  opposite, and a cell with only `-` ("not available") leaves out both kinds. The first row
  is the column names; empty rows are skipped; 1,000 rows, 10 sheets and 1 MB a sheet at most. The server gets the data
  (`google-content.ts`), only from published Google Sheets, and cleans the page after filling it in. A copy is kept for 5 minutes:
  the first visitor after that still sees it while a new one is fetched, and it stays if Google fails. With no copy, or
  once the sheet is unpublished, visitors read "Couldn't load this data." The editor's Preview reads the sheet fresh and
  says what's wrong. A value can be part of an iframe's address: the site is checked after it's filled in.
  `<img data-zoom>` (Mike, Dec 23) opens the whole photo large over the page, header included; X, a click anywhere or Esc closes it.
  `data-zoom="https://…"` opens a larger version instead. `richText` makes the picture a button named by its `alt`, and the pop-out
  is ours (`ZoomPhotos`), outside the sealed box, so a page's own CSS still can't cover the site.
  `<div data-doc="published Google Doc link">` gets the Doc's text (Mike, Dec 23) the same way (`doc-html.ts`): headings one
  level down, paragraphs, bold, italic, links, simple tables and lists, nested and numbered as in the Doc, with none of
  Google's look and no pictures. `data-collapse="h3"` makes each h3 (Google's Heading 2) open and close what's under it, up to
  the next heading as big or bigger. Visitors read "Couldn't load this content." when there's no copy. There's no photo upload for pages (Mike, Dec 23).
  **Refresh now**, at the top right of the admin Pages screen only (Mike, Dec 23), replaces every page's copies (and About's) with
  Google's latest and shows when they were last updated. At most every 30 seconds for each sheet or Doc; the old copy stays if
  Google doesn't answer. Visitors can't refresh.
- **Help** (`/help`, in the footer; Mike, Dec 23) lists guides, as RecDraft does. The first is **Custom pages**
  (`/help/custom-pages`, linked from Pages and its editor), with examples shown as a real page would. **Copy Markdown for AI**
  at its top right copies the same guide plus exact rules, light and dark colors and design advice, to paste into an AI that
  then builds the page. Both come from `custom-pages-guide.ts`: change it whenever pages can do something new.
- **Dashboards** are tiles with back links, no tab bars. A one-league organization has separate **Organization
  settings** and **League settings** blocks, plus Referees, and its league and season pages go back there (Mike, Dec 23).
  An admin on a season's public page goes back to that season's dashboard; everyone else to the league's public page.
  An admin who types or bookmarks `/<org>` lands on its admin page; **Public page** and other links still open the public one
  (Mike, Dec 23). Capitals in an address don't matter.
  Lists of organizations show their logos. Season tiles: Settings, Venues, Teams, Referees,
  Schedule (Referees above it: Mike, Dec 23), Scores and Playoffs; **View schedule** opens the public page.
- A season's **Referees** page has a row of bubbles for each venue: its refs and **No ref** (Mike, Dec 23). No "every game" choice;
  nights and single games can be swapped below.
- A league's **Referees** list has a trash can for each ref (Mike, Dec 23), with Undo: they come off the league and all its
  seasons, their upcoming games open up and their score links stop. Played games keep them, and they stay a player.
  **Mark inactive** only pauses them.
- **Players** belong to the organization: contacts, photos, extra fields, history, merge duplicates, CSV in and out.
  Adding someone to a roster (by hand or CSV) links them by name and asks when unsure. Seasons flag missing contacts.
- **Seasons:** name, start date, weekdays, weeks and skipped dates; times, venues and places to play for all days or per weekday.
  Any league setting can be changed for one season (blank = the league's). Seasons archive by hand or a month after they
  end. Archiving fixes the logo and sponsors; a season archived with no logo shows whatever is added later.
- **Start from** (Mike, Dec 23): New season is its own page and starts fresh from the league's settings or from any
  of its seasons, past ones too. That season's settings, venues, courts, times, game days, weeks, schedule options and playoff
  brackets are copied once (what followed the league still does); teams, games, dates, logo and sponsors aren't. A bracket's
  hand-picked teams become seeds. With a start date, the nights are made too.
  An import has the same choice: the file sets teams, games, dates, venues, times and match format, and the chosen season the
  standings rules, scorecards, schedule options and brackets (so the seeds too).
- **Season templates** (Mike, Dec 23): a named set of season settings, under the league's **Season templates** block (the
  organization's, with one league). It has a season's Settings (name, game days, weeks, scorecards, standings, match format),
  Venues and Playoffs screens (without When: dates are picked per season; Mike, Dec 23) and nothing else. Made fresh or copied from any season or template; a season's dashboard has
  **Save as template**. Start from lists templates first, then the league's seasons, then templates of the organization's
  other leagues in the same sport that the admin also runs; from another league, what followed that league is copied as that
  league has it. Underneath, a template is a season marked `is_template`: always private, never in a list of seasons.
- **League templates** (Mike, Dec 23): with several leagues, organization admins keep copies of a league's settings, contact rules,
  venues and brackets. A new league starts fresh, from a template or straight from one of the leagues. A template starts
  fresh or as a copy of a league, and opens on its own page to change (the league's Settings, Privacy, Venues and Playoffs forms).
  Leagues already made from it don't change.
- **Import a season** (one link above the Active seasons box, not in it; a finished season goes to Past seasons by itself; `season-import.ts`; the files are explained in `docs/season-import.md`): a schedule CSV and an optional teams CSV make a new season, scores and
  playoffs included. Before saving, a preview shows the schedule, the checker, filled brackets and what looks wrong.
- **Brackets fit the season's teams** (Mike, Dec 23; `fitPlayoffs`): with Gold (seeds 1 to 4), Silver (5 to 8) and Plastic
  (9 and 10), an 8-team season skips Plastic. A bracket left with one team is skipped too, and a partly filled one gets
  smaller. The season's Playoffs page says what is skipped, and offers **Update the brackets** when teams joined or left
  after they were made (Fill playoff seeds waits for that).
- **Playoff seeds** (Mike, Dec 23): a **Fill** button for each bracket, and a red **Clear** beside it once it's filled, which goes back to the
  placeholders. Both ask first. A score locks its own bracket: its row disappears, and the whole box once every bracket has one. A bracket's winner moves into the next bracket by itself (Mike, Dec 23).
- **Playoff dates** (Mike, Dec 23): **+ Add date** opens a date and a start time; leaving them makes a bubble ("Tue, Apr 20 · 6:30 PM"),
  or says in red what's missing. Each date has its own start time; tap a bubble to change it.
- **Playoff games** (Mike, Dec 23): under the brackets, by night, looking like the schedule builder. **Edit** changes a game's date,
  time or venue. A game moved that way says "Moved" and stays put when the brackets are saved again, unless its bracket's games change;
  **Reset** (or **Reset all**) puts it back where the settings place it. Scored games are locked.
- **Playoff order is kept** (Mike, Dec 23; `outOfOrder`): a game can't start before the games its teams come from are over, in its own
  bracket or another (the Toilet Bowl before the Finals its winner goes on to), and a bracket's earlier rounds don't start after later
  ones. Neither the settings nor Edit saves otherwise, and Change a night can't move a playoff night past another.
- **Playoffs after the regular season** (Mike, Dec 23): playoffs can be on a date with regular games (a one-day league), but every playoff
  game starts after the last regular-season game is over (its start plus the gap between time slots; exhibitions and called-off games
  don't count). Checked as the date is picked and when a game is moved; the database refuses one that starts before the last regular game does.
  Regular games moved past the playoffs later show as warnings on the Playoffs page. Imports keep what the file says. Underneath, that date has a regular and a
  playoff night. A ref's scorecard link covers both.
  A regular date and the playoffs can share a day; season settings says so in amber, and names regular dates after the playoffs start.
- **One game at a time on a court** (Mike, Dec 23): a playoff game can't be moved onto a court that's in use then (its length is minutes per
  set × the most sets), and brackets on one night work around each other. The schedule page marks two games at one venue and time in red on
  the games, and **Save schedule** waits until every red one is fixed.
- **A season's end date** is its last night, playoffs included, kept by the database as nights are added, moved or removed (Mike, Dec 23).
- **Team color:** a swatch, the color wheel or a hex code (Mike, Dec 23).
- **Import teams** (season → Teams): Team, Division, First name, Last name, Captain. No contact info.
- **Divisions** (Mike, Dec 24; this replaces "no divisions anywhere"): a season can be split into two or more, off by default. A group that
  never shares a playoff with the others is still its own league. They follow the season's match format, tiebreakers and venues.
  - **Season settings → Divisions**: a switch, their names, and **Cross-division games count in the standings** (on to start). They stay off
    until two are named (the database refuses it too). With two left, neither can be deleted. Off keeps the names and each team's. A season
    started from another season or a template takes the names and the switches, not the teams.
  - **Teams page**: a division picker by each team, the list grouped by division, teams without one first in amber. Changing one with results
    asks first; one with scheduled games says they were made for the old division.
  - **Imports** read a Division column. Two or more turn them on; one leaves them off and says so.
  - **Standings**: a table for each division. A cross-division game counts for both teams, each in its own table, or, with the switch off,
    for neither: then it's like an exhibition (no streak, no seeds, and **Fill** doesn't wait for it). "Place" on a team page is in its division.
  - Filling playoff seeds waits until every team has a division.
  - **Season page**: buttons **All · North · South** above it. One narrows the standings, schedule and teams to it, and is in the address
    (`?division=north`), kept when switching between Standings and Schedule. A playoff game whose teams aren't known yet stays.
  - **A cross-division game** has a gray "Cross-division" label and each team's division under its name, on the schedule, its match page and
    the schedule builder, not in calendars. It's worked out from the two teams, never stored. A playoff game keeps its bracket label.
  - **Playoffs → Combined playoffs** (shown with divisions on, off to start): on, one set of brackets for every division, each seed a place in
    a division ("1st, North"), taken in turn (1st North, 1st South, 2nd North…), so four teams play N1 v S2 and S1 v N2. Every seed can be
    changed; a first-round game inside one division is noted in amber. Off, each division plays the season's bracket setup on its own
    ("North · Finals"), so a team can't be picked by name. A seed its division has no team for is left out. Turning divisions or this on or
    off, or moving teams, makes the brackets out of date: the Playoffs page offers to update them.
  - **Schedule page**: **Cross-division games** (off to start: teams play only their own division) and, once on, **Finish own division first**
    (on to start: everyone plays each team in their division once, then cross-division games fill the rest; off, they're mixed in, as in a
    season without divisions). Divisions share nights, times and venues. A smaller division plays rematches or sits out until the biggest is
    done, and when the weeks run out the page says there's no room for cross-division games. With two odd divisions the two teams sitting out
    play each other. The ranked rules, locked games and Improve work as usual and never give the checkboxes up; Improve replaces games they
    no longer allow. Every team needs a division before a schedule can be made.
  - **Swiss with divisions**: **Opponents** is own division, other division (1st plays near 1st, by place in the division) or anyone.
  - **Importing a past season**: a playoff game between two divisions means they shared the playoffs; otherwise each has its own brackets.
- **Captains:** a team can have any number (the star on its roster), and each gets the same links and scorecards (Mike, Dec 23).
- **Schedule page** (season → Schedule): see "Schedule page" below. Export: CSV, or LeagueLobster's format.
- **Link previews:** a public link in a text or chat app shows the organization's logo, the page's name and one line about
  the organization (Mike, Dec 23).
- **Public season page:** standings (columns and order are a league setting a season can change), schedule by week,
  playoffs and brackets (brackets above teams on desktop; Mike, Dec 23). Tabs on a phone, Standings first but the schedule opens by default; standings left of
  the schedule on desktop, and the schedule checker, when switched on, right of it (above it
  in a window under 1280px) (Mike, Dec 23). Team pages are as public as their season: an Add to calendar
  button (it asks first, then Apple or Outlook, Google, or copy the link), the roster, then the schedule (Mike, Dec 23).
  Each playoff night the team may still play on holds one tentative entry, from the night's first game to the end of its
  last (minutes per set × the most sets): named for its bracket, or "Playoffs" when several share the night. Calendar titles are
  the organization and what it is: "BVLA Match", "BVLA Finals", "BVLA Exhibition", or "BVLA Playoffs" for such a shared night; the
  teams come first in the notes (Mike, Dec 24). The team's own
  game replaces it once known (calendar apps show that as one entry removed and another added), and a night they can't
  reach any more goes (`playoffNights`, Mike, Dec 23). A season setting, off to start, shows captains under team names on the schedule: "(Ashley)", with a last initial only when
  two captains in the season share a first name (`captain-names.ts`). Under the team name: record, place, and a win or loss
  streak of two or more until the season's last game is in. Playoff games never count in the standings; once
  the season has a champion (the winner of the top seed's bracket, so never the Toilet Bowl's), a small gold trophy sits
  by their name there (`champions`, Mike, Dec 23). The schedule (Mike, Dec 22):
  - A block per week (Monday to Sunday) under a heading that stays on screen, below the menu: week number, a big date, and badges for
    this week (or up next), playoffs and no games.
  - A card per game: time and court on top, "vs" in the middle, one team on the left and the other on the right. A
    result shows the sets won in the middle, the winner bold and the loser dimmed, set scores underneath. Cards go in even rows that fill the width, up to three across: 4
    games are 2 and 2, never 3 and 1 (Mike, Dec 23). Where only two fit, an odd number goes three across if it can, or in one column.
  - Team names are centered in two equal columns, so they line up down the page (Mike, Dec 23).
  - **Hide past games** / **Show past games**, in gray italics under the heading (Mike, Dec 23; remembered on the device): a game is
    past with a result, once its night is over, or when its time is up. And **Jump to this week**.
  - A red **LIVE** tag on a game from its start time until its result or until its time is up (`matchMinutes`). It goes by the clock (Mike, Dec 23).
  - Refs show by first name, with a last initial only when two share one (`firstNames`, Mike, Dec 23). Admins, and leagues that
    show last names, see full names.
  - Placeholders (Mike, Dec 23) leave out the game's own bracket ("Winner of Losers round 2"); from another bracket it's only
    "Winner of Toilet Bowl" or "Runner-up of Toilet Bowl".
  - A double elimination's second final is greyed out until the losers' side wins the first one, and disappears if the unbeaten
    team does (Mike, Dec 23; `secondFinal`). It isn't "Postponed", and isn't on a team's page unless it's played.
  - Admins of the league (and its organization) get **Add score** / **Edit score** on every game with two teams, until
    the season is archived.
  - Playoff games without a date are listed last, under "Playoffs, dates to be set".
- **Match page** (`/<org>/games/<id>`, Mike, Dec 23): the score (or "vs") on a schedule card opens it, as does the score on a
  team page; team names still open the team. It shows the date, place, both teams, the score, every set, the ref, rosters
  with names as the team page shows them, and the score buttons for whoever has them on the schedule. Single-score sports
  show only the final score unless the league turns on **Score by quarter** (half, period or inning; off to start). Then its
  admins add those on the match page. They must add up to the final score, and are hidden if it's changed later.
- **Logos and sponsors:** organization → league → season, each able to use its own. A league's sponsors work like a season's
  (Mike, Dec 23): none, the organization's (to start), those plus its own, or only its own.
- **Exhibition matches** (Mike, Dec 23): an Exhibition checkbox in the add/edit score box (Scores page, public schedule and match page; it saves with or without a score), under Edit on the Schedule page, or Type `Exhibition` in a schedule or the
  season import. Played, scored and shown like any other with an "Exhibition" label, but left out of the standings, the playoff
  seeds and the streak. Playoff seeds don't wait for one without a score.
- **Playoff scorecards** (Mike, Dec 23): when refs get scorecards, those for playoff nights go to **All refs** of the season, in case they switch
  (one each, with only that night's playoff games), or to **Specified refs**, the ones on the games (to start).
  A ref's open page updates itself when another ref saves a playoff score, so the next game's teams fill in: the one live page (Mike, Dec 23).
- **Scorecards on or off** (Mike, Dec 23): a switch by the block's title, on the league and the season. On opens the settings; off
  folds them away (kept) and sends nothing. New seasons start with the league's switch, or with that of the season they start from.
- **League settings with one league** (Mike, Dec 23) leave out the league's name, web address and homepage: they're the
  organization's, and the league takes the organization's name (a database trigger). With several leagues the web address sits
  right under the league's name. The number of teams is a maximum.
- **League privacy** (several leagues) follows the organization in one line until **Change for this league** opens its own
  settings; "Same as the organization" goes back (Mike, Dec 23).
- **Standings columns** start without set win %; it's there to add (Mike, Dec 23). Tiebreakers are unchanged.
- **Scores** (design in `docs/scores.md`):
  - A season's Scores page for admins: enter, clear, forfeit, cancel or postpone any game, approve or deny disputes,
    and copy, email or turn off captains' and players' links.
  - Personal link pages (`/s/<token>`) for captains, players and refs: check and confirm a score, enter their games,
    "That's not right". No sign-in; never cached or indexed; a turned-off link stays off. Laid out like Mike's
    mock-up: a card per game with the court, time and teams, and a box per set.
  - Scorecards go out before each night's games by text, email or both, once the season's switch is on.
  - "Not right?" on finished games on a public, unarchived season's schedule (not on the bracket drawing): name, note
    and the right score, sent to admins. Limited per visitor and per game.

## Web addresses (Mike, Dec 23)

- **An organization picks its address when it's created**, and the page says while typing if it's already in use. After that
  the box in Organization settings is greyed out: **Request a change** (address, optional reason) goes to the site admins by
  email and to **Address requests** in the console, to approve or decline. Whoever asked gets an email. One request at a time.
- **Leagues and seasons change theirs freely** (box under the season's name; League settings, under the name, except the main league, which
  lives at the organization's address). It only can't clash with the organization's other leagues and seasons. For a new one
  the address follows the name until it's edited, as in RecDraft.
- **Old addresses keep working**, however many there have been, on public and admin pages (`old_addresses`, filled by a
  database trigger). They open the page; they don't redirect. Renaming never changes the address.
- **Reusing one asks first:** "You've used "fall" before, and old links to it still open Fall 2026." Going ahead points it at
  the new season or league for good. A season import shows the same warning.
- An organization's old address is never given to another organization. Private things don't show through old
  addresses. Only an organization admin can reuse an address whose old links lead to another league's things.

## Hierarchy

```
Organization      ("multiple leagues", phone/email rule, private)
 ├─ Player        (+ private contacts; + conflict rules "never at the same time")
 │   └─ Official  (a ref; non-playing refs are players who aren't on a team; adding a new one needs a phone, email optional)
League            (sport, time zone, privacy, who enters scores, tiebreaker order, set format and scoring)
 ├─ Venue ─ Court (zero or more; a park has none)
 └─ Season ─ Team ─ roster (captain flag)
     └─ Event     (what's played; a season has one, tournaments later have none)
         ├─ Time slots, courts used, nights (with blackouts, playoff nights)
         ├─ Scheduling rules (schedule_rules), team requests (preferred byes, early/late), team conflicts
         ├─ Matches ─ sets
         ├─ Brackets (linked through match feed pointers; best of N per bracket)
         ├─ Ref assignments (season, court, night, match)
         └─ Links (captain, player, ref)
```

## Schedule page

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

## Send a message (Mike, Dec 23)

A tile on the season page: an admin writes a message (up to 500 characters) to one team or everyone in the season, with a
box to add the refs. It shows the text and email first, goes the way the season sends scorecards, once per person, and
says how many it reached. Each one is in Activity.

## Season engine (`src/lib/games`)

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
- **Sets** (`sets.ts`): fixed sets (every set counts: BVLA's regular season) or best of N (playoffs). Ties in a set
  only where the league allows draws. Volleyball scoring (to 25, last set to 15, win by 2) gives warnings, not errors.
  Forfeits count as every set needed, no points.
- **Standings** (`standings.ts`): the league's ordered tiebreakers from set %, match record, head-to-head, point %,
  point difference, sets won. Head-to-head is set % in the games among the teams still tied; when a tiebreaker splits a
  group, each smaller group starts over from the first tiebreaker. Teams level on everything share a rank and are listed by name, so a new season's
  standings are alphabetical (Mike, Dec 24). Standings are
  worked out from results each time, never stored.
- **Round names** (Mike, Dec 23): single elimination is Final, Semifinal, Quarterfinal, Round of 16. A short first round
  is the Play-in when under half of it is played (9 teams: 8 v 9), else the First round. Double elimination says the side:
  Winners round 1, Winners final, Losers round 1, Losers final, then the Final (never "Championship", Mike, Dec 23). Games are numbered when a round
  has several (`gameName`).
- **Brackets** (`brackets.ts`): single elimination (optional third-place game) and double elimination (optional reset
  final), standard seeding with byes for the top seeds, linked brackets (entrants can be another bracket's round losers,
  e.g. the Toilet Bowl), a whole bracket's winner or runner-up as another bracket's seed (the Toilet Bowl winner as the
  Finals' 4th seed), a match length per bracket, and the feed pointers the database follows.
- **Scores** (`scorecard.ts`, design in `docs/scores.md`): who enters scores (refs, coaches, captains, all players;
  league default, season override); the ref for a match: a season default per court ("Ref A on Court 1") or for the
  whole night, overridden for one night (on a court or all courts) or one match (match → night on a court → night →
  season on a court → season; "no ref" can override); who may enter, confirm or dispute a score, and who is asked to
  check one. `src/lib/scores.ts` applies these to saves, disputes, personal links and emails. Admins have a Scores
  page per season. Every list of games goes by time, then venue in reading order (Court 1, 2, 10). The link page's states and order are in `link-page.ts`.
- **Links** (`links.ts`): 24-character tokens. Personal links last until the season is archived or they're turned off.
- **Team import** (`team-import.ts`): one row per player (Team, First name, Last name, Captain); explains every problem by line.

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

## Working on it

- A push to `main` deploys to Vercel, and Supabase's GitHub integration applies new migrations a minute or two later. A
  new migration's number must be later than the last one's. Work goes in tested batches, then Mike gets a short test list.
- Before a push: typecheck, lint, tests, `npm run db:test` and a build, all passing. After: the deployment is ready, the
  migration is applied and there are no new runtime errors.
- Run one test file with `npx vitest run --dir src <file>`; without `--dir src`, copies in agent worktrees run too.
- Mike does these in dashboards: Vercel and Supabase settings, email templates (`supabase/email-templates`), Twilio.
- Scheduled scorecards: Supabase calls the site every minute (`docs/scores.md`, Scheduler). Secrets live only in Vercel and
  Supabase Vault, never in the repository.
