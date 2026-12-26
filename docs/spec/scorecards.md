# Scores, scorecards and refs

Who enters scores and how, refs, texts and emails. The design in detail is `docs/scores.md`. Part of the spec: start at `SPEC.md`.

## Scores and scorecards

- **Scores** (design in `docs/scores.md`):
  - A season's Scores page for admins: enter, clear, forfeit, cancel or postpone any game, approve or deny disputes,
    and copy, email or turn off captains' and players' links.
  - Personal link pages (`/s/<token>`) for captains, players and refs: check and confirm a score, enter their games,
    "That's not right". In a best of, the sets that aren't needed lock by themselves, here, in "Not right?" and for admins
    (Mike, Dec 25). **View schedule** opens the season's public page, unless it's private (Mike, Dec 25); a ref's own page of every game to score is **Score any game** (Mike, Dec 26). No sign-in; never cached or indexed; a turned-off link stays off. Laid out like Mike's
    mock-up: a card per game with the court, time and teams, and a box per set.
  - **A ref's score saves by itself** (Mike, Dec 26): 2 seconds after the last change (10 if the score looks unfinished, like 19-2), or at once when they tap out of the card or put the phone
    away, as soon as every set that's needed is in. **Save** stays, to save right away, and for forfeits and replacing a score someone else saved
    meanwhile. Captains and players still press Save, since that asks the other team to check it. Anything typed and not saved yet is kept on the
    phone, and comes back if the page reloads.
  - Scorecards go out before each night's games by text, email or both, once the season's switch is on.
  - "Not right?" on finished games on a public, unarchived season's schedule (not on the bracket drawing): name, note
    and the right score, sent to admins. Limited per visitor and per game.
- **Scorecards on or off** (Mike, Dec 23): a switch by the block's title, on the league and the season. On opens the settings; off
  folds them away (kept) and sends nothing. New seasons start with the league's switch, or with that of the season they start from.
- **Missing contact info** shows on the dashboards only for seasons with scorecards on, folded into one line past two people (Dec 26).
- **Missing-score reminder** (Mike, Dec 23): one text or email a night to whoever still has scores to enter, 18 hours after their last
  game unless the league or season picks another time (`docs/scores.md`).
- **Playoff scorecards** (Mike, Dec 23): when refs get scorecards, those for playoff nights go to **All refs** of the season, in case they switch
  (one each, with only that night's playoff games), or to **Specified refs**, the ones on the games (to start).
  A ref's open page updates itself when another ref saves a playoff score, so the next game's teams fill in: the one live page (Mike, Dec 23).
- **Exhibition matches** (Mike, Dec 23): an Exhibition checkbox in the add/edit score box (Scores page, public schedule and match page; it saves with or without a score), under Edit on the Schedule page, or Type `Exhibition` in a schedule or the
  season import. Played, scored and shown like any other with an "Exhibition" label, but left out of the standings, the playoff
  seeds and the streak. Playoff seeds don't wait for one without a score.

## Refs

- A season's **Referees** page has a row of bubbles for each venue: its refs and **No ref** (Mike, Dec 23). No "every game" choice;
  nights and single games can be swapped below.
- **Setting a ref on the night** (Dec 26): tonight's games that started with no ref and no score get the ref set now. A game that had one keeps
  them, and the page says to swap those one at a time. A game with a score, or on an earlier night, never changes.
- **When refs don't enter scores**, the season's Referees page says a ref's link has no score boxes, and so does the link (Dec 26).
- **A ref added mid-evening** (Mike, Dec 26): setting someone on tonight's games after their scorecard's time opens **Send scorecards now**
  with them picked, and a line with **Send it now** stays until they've been sent one. It never sends one twice. With scorecards on, it also goes out by itself before
  their next game, or right away if a game without a score started in the last two hours.
- A league's **Referees** list has a trash can for each ref (Mike, Dec 23), with Undo: they come off the league and all its
  seasons, their upcoming games open up and their score links stop. Played games keep them, and they stay a player.
  **Mark inactive** only pauses them.
- **Leagues without refs** (Mike, Dec 23): **This league has refs** in League settings. Off hides the Referees screens, the Refs scorecard
  choice, **Change ref** and ref names everywhere in the league and its seasons, and nothing is sent to refs. Who refs what is kept for
  turning it back on. If only refs entered scores, captains do.

## Send a message (Mike, Dec 23)

A tile on the season page: an admin writes a message (up to 500 characters) to one team or everyone in the season, with a
box to add the refs. It shows the text and email first, goes the way the season sends scorecards, once per person, and
says how many it reached. Each one is in Activity.

## Score engine (`src/lib/games`)

- **Sets** (`sets.ts`): fixed sets (every set counts: BVLA's regular season) or best of N (playoffs). Ties in a set
  only where the league allows draws. Volleyball scoring (to 25, last set to 15, or to 25 as well in a best of 3 (Mike, Dec 25), win by 2) gives warnings, not errors.
  Forfeits count as every set needed, no points.
- **Scores** (`scorecard.ts`, design in `docs/scores.md`): who enters scores (refs, coaches, captains, all players;
  league default, season override); the ref for a match: a season default per court ("Ref A on Court 1") or for the
  whole night, overridden for one night (on a court or all courts) or one match (match → night on a court → night →
  season on a court → season; "no ref" can override); who may enter, confirm or dispute a score, and who is asked to
  check one. `src/lib/scores.ts` applies these to saves, disputes, personal links and emails. Admins have a Scores
  page per season. Every list of games goes by time, then venue in reading order (Court 1, 2, 10). The link page's states and order are in `link-page.ts`.
- **Links** (`links.ts`): 24-character tokens. Personal links last until the season is archived or they're turned off.
