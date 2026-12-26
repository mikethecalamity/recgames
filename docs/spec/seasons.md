# Setting up a season

Creating, copying, archiving and deleting seasons; teams; the match format. Part of the spec: start at `SPEC.md`.

## Seasons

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
- **Time slots:** changing a slot's time asks, then moves its unplayed games to the new time (Mike, Dec 23); one with a result keeps the
  time it was played at. A new season with an end date works out its weeks from it when the game days are picked.
- **Changing the match format** mid-season (Mike, Dec 24): regular games without a score take the new one; scored games keep theirs. When
  games were already scored another way it asks first. It can't go below the number of sets a game was scored with. A league's change
  reaches the seasons that follow it, not archived ones.
- **A season's end date** is its last night, playoffs included, kept by the database as nights are added, moved or removed (Mike, Dec 23).
- **Unarchiving a season** makes its players active again (Dec 26): players on a current team are never inactive. Ones an
  admin removed (`players.removed_at`) stay out.
- **Past seasons** show 5 a page with a menu for more, like RecDraft. On the public homepage beside an About (desktop), they start with as
  many as reach the bottom of it (Mike, Dec 23).
- **Deleting a season** (Mike, Dec 23): the trash can on a past season asks for its name, then erases its scores too, after the Undo bar.
  An active season with results can't be deleted; archive it first.

## Teams

- **Team color:** a swatch, the color wheel or a hex code (Mike, Dec 23).
- **Captains:** a team can have any number (the star on its roster), and each gets the same links and scorecards (Mike, Dec 23).
