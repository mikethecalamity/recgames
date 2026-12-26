# Public pages

What visitors see: organization, season, team and match pages, standings, calendars, custom pages and help. Part of the spec: start at `SPEC.md`.

## Organization pages

- **Public pages** (`/<org>`, `/<org>/<x>`, `/<org>/<league>/<season>`): private organizations and leagues show as
  not found to anyone but their admins. With several leagues, the organization's homepage shows each active league and
  season as one block, then the leagues; past seasons are on each league's page (Mike, Dec 23). The lists show admins only
  what the public sees: private leagues and seasons aren't on them, but open from the dashboard. An active season has a red
  **IN SEASON** badge from its start date to its end date, and a gray **UPCOMING** one before. The logo is big and washed
  out behind every public page (Mike, Dec 23).
- **Social media** (Mike, Dec 23): Facebook, Instagram and TikTok handles in Organization settings (a pasted link works too). Their logos
  show at the bottom of every public page of the organization and open its page there in a new tab; one left empty isn't shown.
- **Link previews:** a public link in a text or chat app shows the organization's logo, the page's name and one line about
  the organization (Mike, Dec 23).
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
- **Help** (`/help`, in the footer; Mike, Dec 23) lists guides, as RecDraft does. One is **Custom pages**
  (`/help/custom-pages`, linked from Pages and its editor), with examples shown as a real page would. **Copy Markdown for AI**
  at its top right copies the same guide plus exact rules, light and dark colors and design advice, to paste into an AI that
  then builds the page. Both come from `custom-pages-guide.ts`: change it whenever pages can do something new.
- **Running your league** (`/help/admin`, Mike, Dec 26) explains every admin screen, with pictures in light and dark. Its words are in
  `admin-guide.ts`: a change to an admin screen updates them too, and `tools/help-shots` retakes the pictures.
- **Registration forms** (`/help/registration`, Mike, Dec 26) is a **Coming soon** guide: what registration will do, with mockups and
  examples to try. Nothing on it is real yet, so it's left out of search engines and the sitemap. A form is plain text, by hand or by AI;
  `form-text.ts` reads it, and the examples run through it. The words are in `registration-guide.ts`.

## Season, team and match pages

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
  - Weeks are numbered once regular games are on the schedule; before that, playoff nights are headed "Playoffs" (Dec 26).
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

## Standings

- **Standings columns** start without set win %; it's there to add (Mike, Dec 23). Tiebreakers are unchanged.
- **Ranking order** in settings: the first rule ranks the teams (set win % to start), and the next ones split teams tied on it. Wins only count
  if a rule uses them.
- **Standings** (`standings.ts`): the league's ordered tiebreakers from set %, match record, head-to-head, point %,
  point difference, sets won. Head-to-head is set % in the games among the teams still tied; when a tiebreaker splits a
  group, each smaller group starts over from the first tiebreaker. Teams level on everything share a rank and are listed by name, so a new season's
  standings are alphabetical (Mike, Dec 24). Standings are
  worked out from results each time, never stored, so a corrected score fixes everything.
