# RecDraft parity: admin screens (mapped Dec 21)

RecDraft's admin UI is the model (Mike: "lean and mean, thoroughly vetted"). Match it unless a row says otherwise. Paths:
RecDraft `src/app/[league]/admin/...`, RecGames `src/app/[org]/admin/...`. Draft-only features (draft rules, board,
picks, mock drafts, trades, captain drafts) don't apply.

## League settings

- Sections, in RecDraft's order: Logo, League settings, Contact info, Privacy, Positions (skip), Player info fields,
  Sponsors. RecGames has only League settings (with Scorecards, Standings, Match format, which stay).
- Contact info: RecDraft uses per-requirement switches (require player phone / email, captain phone / email). Use
  the same switches, but on the organization's settings, since contact info belongs to the organization (Mike, Dec
  20); they replace the "Player contact info" segmented control.
- "Default sort" (First name / Last name) is missing.
- Intro text: "These are the league's defaults. Each new season starts with them and can change them for that season."
- Sport and time zone are RecGames-only; keep them at the top of League settings.

## League dashboard

- Header: back link, privacy button in the header actions, notice "🔒 Private: only admins can see this league".
- Tiles: Admins (🔑), Settings (⚙️ with a one-line summary of the settings), Players (👥, with a duplicate warning),
  Analytics (📊, later), Activity (📈). RecGames has Settings and Admins only.
- RecDraft has no League/Settings/Admins tab nav under the dashboard; RecGames does. Drop it.

## Seasons list and new season

- "+ New season" beside "Active seasons (n)"; "+ Import" beside "Past seasons". Empty states: "No active seasons.
  Create one to set it up." and "Archived seasons show up here".
- Row actions: amber "N to fix" link, Open, Archive, Delete.
- New season is its own page (`seasons/new`): name and address (NameSlug), Starts/Ends (MonthYear), "Season link
  (optional)", "Start from" (a past season or "League settings (blank season)") and "Also copy its players…".

## Season page and settings

- RecDraft has a season settings page: Logo, Season (name, address, dates, link), Sponsors, archived notice; the
  season dashboard shows tiles (Roster, Captains, Settings…). RecGames has name and dates on the season page only.
- Delete: RecDraft confirms with confirm() and an Undo bar; RecGames asks to type the name. Use RecDraft's.

## Confirm texts

- League private adds "…and it can be found from the home page."
- Archive: "Archive this season? It moves to Past seasons and becomes read-only. You can unarchive it any time."

## Admins, /admin, account

- League admins intro covers players and seasons; "Also a player" (link your login to your player) is missing.
- /admin rows show a season summary, not "Owner · Private". Create form: an AddButton that opens a card with name,
  URL, the texting checkbox with a "How texts work" link, Cancel and Create.
- "Coming soon" items use a Tile with a "Next up" pill, not a dashed box.
- Show the texting banner on /admin like RecDraft.
- Account: name hint mentions "Activity and Admins pages"; captain-link account view is missing.
