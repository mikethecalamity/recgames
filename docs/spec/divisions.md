# Divisions

Everything about splitting a season: settings, standings, schedule, playoffs and imports. Part of the spec: start at `SPEC.md`.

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
- **Each pair plays N times** is exact, and comes before even game counts: with divisions of 4 and 3, the bigger one plays more games (Dec 26).
  The checker compares a pair with the others in its division, or with the other cross-division pairs.
