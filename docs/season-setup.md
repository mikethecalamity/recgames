# Season setup, venues and playoffs (decided Dec 21)

Mike's decisions. RecDraft is the model for how every admin screen looks and feels: dashboards of tiles, no tab bars.

## Dashboards

- No tab bars under the organization, league or season dashboards (RecDraft has none). Tiles and back links do it.
- **Season dashboard** looks like the league and organization ones. Tiles in this order: **Settings, Venues, Teams,
  Playoffs**. A **View schedule** button opens the public schedule page, like RecDraft's "View draft board".
- **Organization dashboard** gets a **Venues** tile.

## Season settings

- Every league setting can be overridden per season (scorecards, tiebreakers, match format, playoffs, venues, …).
  The season shows the league's value until changed, with a way back to "Same as the league". Stored as nulls on
  `events` (null = the league's), as the schema already does.
- Season dates: start and end, how often it plays (weekly), and dates it doesn't play (blackouts: listed, no games).

## Venues

- The organization keeps the venue list: name, address, notes, zero or more courts (a park has none).
- A league picks its default venues; each season picks its venues, courts and time slots, starting from the
  league's. A park season can have one time slot.

## Playoffs

Set up on the league (default for new seasons), overridable per season. A list of brackets, each added, set up and
saved on its own:

- **Name** (e.g. "Toilet Bowl", "Finals"), **type** (single or double elimination) and **number of teams** (any size;
  byes for the top seeds).
- Double elimination: a switch for the **reset game** (if the team from the losers' side wins the final, both have one
  loss and they play again). Single elimination: optional third-place game.
- **Per division or all teams together:** a setting on each bracket.
- **Seeds:** one row per seed (1…N), each with a dropdown: "1st seed", "2nd seed", … (regular-season standings), the
  league's teams by name, and other brackets' results: "<Bracket name> winner" (and runner-up). BVLA: Toilet Bowl =
  5-team double elimination of seeds 4–8 (the bottom five); Finals = seeds 1–3 plus "Toilet Bowl winner" as the 4th.
- **Match format:** one rule for the whole bracket, or per round (e.g. Finals: semifinals best of 3, final best of 5;
  Toilet Bowl: one set every game).
- **Dates and times:** check one or more dates for each bracket, a start time and the time per set. Matches are
  placed in round order: a game that depends on another starts at least one game length after it. Times are
  approximate ("done when they're done"); admins can move games.
- **Fill playoff seeds:** a button on the admin schedule, once the regular season is complete, that puts the teams
  in every seed slot. Until then brackets show placeholders ("1st seed", "Winner of semifinal 2").

## Public schedule page

- Its own public page (the season's "View schedule"): each night with times, courts, the teams and the scores once
  entered; then the playoff games with their times; then the brackets at the bottom, with placeholders until the
  teams are known.
