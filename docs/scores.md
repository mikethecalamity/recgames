# Scores: entering, checking and disputing (design, Dec 22)

Mike's decisions are in `docs/handoff.md` (Scores) and `TODO.md` item 10. This is how they're built.

## Who enters scores

- A multi-select, on the league with a season override: **Refs, Coaches, Captains, All players**
  (`leagues.score_entry`, `events.score_entry` null = the league's). It replaces the one-choice `scorecard_mode`
  (`ref` → refs; `captains` → captains; `players` → captains and players). At least one. "Coaches" shows only when the
  league has coaches turned on (not built yet).
- Admins always can, whatever is picked. On an archived season they unarchive it first.

## What happens to a score

1. **It counts right away** in standings and brackets, whoever entered it.
2. A ref's or an admin's score is **confirmed**. Nothing else to do.
3. A captain's, coach's or player's score is **entered**, waiting for the other team. The same role on the other team is
   asked to check it (a team with nobody in that role: its captains; no captain: nobody is asked, and it stays entered).
   They either:
   - **Confirm** it, or
   - say **"That's not right"** and give the right scores. That's a dispute: the score stays as it is until an admin
     decides. (No back-and-forth of the two teams overwriting each other.)
4. The team that entered it can fix its own score until the other team confirms. After that it takes an admin or a
   dispute.
5. An admin changing a confirmed score doesn't ask anyone again.
   A ref may change a confirmed score only if theirs was the last save.
6. Scores can be entered any time after the game, not only that night, until the season is archived.

## Disputes

- **Anyone can dispute a finished game** on a public season: a small "Not right?" on the game opens a box with the
  corrected scores, their name (required) and a note (optional). From a personal link the name is known.
- Admins of the league and organization get an email (a text too, once texting is on), and see it at the top of the
  season's Scores page: what's there now, what they say it was, who said it, with **Approve** and **Deny**. When the
  name matches someone on either roster, admins also see their contact info. The public never does.
- Approving saves the new score as confirmed. If it changes who moved on in a bracket whose next game already has a
  score, it's refused with the reason, and the dispute stays open.
- Public disputes are limited: a few per game and per visitor (as the contact form is), nothing is shown publicly,
  and the text is never rendered as HTML.

- A dispute sent from a personal link freezes that game for all links until an admin decides. A public one doesn't,
  so a stranger can't stop a team confirming.
- Approving is refused if the score or the teams changed since the dispute was sent.
- Limits are checked in the database: per public visitor an hour, open ones per game and per link, 20 open public ones a season.
- "Check this score" goes out when a score starts waiting, then at most once per game every 3 hours.
- Nothing is emailed or texted unless `SITE_URL` is set: links never use the address a request claims.

## Personal links

- One link per person per season, `/s/<token>`, for captains, players and refs who may enter scores. It works until
  the season is archived or the admin turns it off; taking someone off the roster stops it at once (checked on every
  request). A link never signs anyone in and never opens admin pages. The page isn't indexed and sends no referrer.
- The page shows their games (team or reffing), next one first, a card per game with a box per set, Save on each card,
  and what's waiting for them ("Check this score").
- Admins copy or email links from the season (Scores page). **Texting is off** until carrier registration and opt-in are
  done: code asks one place (`textingOn()`), which is false unless `LEAGUE_TEXTS_ON=1`.

## Refs

- The season's Refs page: pick refs from the organization's players, a usual ref per court or for every game, and
  swaps for one night (all courts or one) or one game, including "no ref". Rules already in
  `src/lib/games/scorecard.ts` (`refFor`).

## Data

- `save_match_result` stays the only way a score is written.
- `score_disputes`: match, proposed sets (or forfeit), name, note, player when known, status (open, approved,
  denied), who decided and when. Readable by that league's admins only; written by the server and the decide function.
