# Playoffs

Brackets, seeds, dates and moving games. With divisions, also read `docs/spec/divisions.md`. Part of the spec: start at `SPEC.md`.

## Setup and games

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
- The final gets the first venue when the third-place game is beside it, if both are the same length (Dec 26).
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

## Bracket engine (`src/lib/games`)

- **Round names** (Mike, Dec 23): single elimination is Final, Semifinal, Quarterfinal, Round of 16. A short first round
  is the Play-in when under half of it is played (9 teams: 8 v 9), else the First round. Double elimination says the side:
  Winners round 1, Winners final, Losers round 1, Losers final, then the Final (never "Championship", Mike, Dec 23). Games are numbered when a round
  has several (`gameName`).
- **Brackets** (`brackets.ts`): single elimination (optional third-place game) and double elimination (optional reset
  final), standard seeding with byes for the top seeds, linked brackets (entrants can be another bracket's round losers,
  e.g. the Toilet Bowl), a whole bracket's winner or runner-up as another bracket's seed (the Toilet Bowl winner as the
  Finals' 4th seed), a match length per bracket, and the feed pointers the database follows.
