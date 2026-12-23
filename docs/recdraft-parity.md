# RecDraft parity: admin screens (what's left)

RecDraft's admin UI is the model (Mike: "lean and mean, thoroughly vetted"). Match it unless a row says otherwise. Paths:
RecDraft `src/app/[league]/admin/...`, RecGames `src/app/[org]/admin/...`. Draft-only features (draft rules, board,
picks, mock drafts, trades, captain drafts) don't apply.

## Dashboards

- Analytics tile (📊): later.

## Seasons list and new season

- "+ New season" beside "Active seasons (n)"; "+ Import season" above the box, at its right (Mike, Dec 23). Empty states: "No active seasons.
  Create one to set it up." and "Archived seasons show up here".
- Row actions: amber "N to fix" link and Open.
- New season is its own page (`seasons/new`): name and address (NameSlug), Starts/Ends (MonthYear), "Season link
  (optional)", "Start from" (a past season or "League settings (blank season)") and "Also copy its players…".

## Season page and settings

- RecDraft's season settings page also has Logo, Season (address, link), Sponsors and an archived notice.

## Confirm texts

- Archive: "…becomes read-only". Not added: archived seasons can still be edited, so make them read-only first.
- League private doesn't say "found from the home page": only organizations are searchable there.

## Waiting on a feature

- Texting banner on /admin and the "How texts work" link on the create form: RecGames sends no texts yet and has no
  page about them.
- Account: captain-link view (captains don't sign in yet).
