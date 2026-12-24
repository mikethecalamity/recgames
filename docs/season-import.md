# Importing a season

Two CSV files make a whole season, past or upcoming:

1. **Schedule** (required): one row per game, with scores for the ones that were played. Playoff games go in here too.
2. **Teams** (optional): one row per player. Without it, the teams come from the schedule, with no players.

Go to the league → **Import season** (above Active seasons), add the files and press **Read the files**. You see a
preview and answer any questions first. Nothing is saved until you press **Import season**.

Under **Start from**, keep the league's settings or pick one of its seasons to use that season's standings rules, scorecards and
playoff brackets instead. If you keep the league's, set these up in the league **before** importing:

- **Sport**, and the match format and tiebreakers. The standings, and so the playoff seeds, are worked out with the tiebreakers.
- **Playoffs**, if the file has playoff games (see [Playoffs](#playoffs)).

## 1. Schedule file

```csv
Date,Time,Venue,Type,Home,Away,Status,Set 1,Set 2,Set 3
2026-09-08,7:00 PM,Riverside Park Court 1,Match,Net Gains,Block Party,Final,25-20,25-18,25-21
2026-09-08,7:00 PM,Riverside Park Court 2,Match,Spike Lee,Sand Crabs,Final,25-22,18-25,25-19
2026-09-15,7:00 PM,Riverside Park Court 1,Match,Net Gains,Sand Crabs,Final,25-17,25-23,20-25
2026-09-15,7:00 PM,Riverside Park Court 2,Match,Spike Lee,Block Party,Away forfeit,,,
2026-09-22,7:00 PM,Riverside Park Court 1,Match,Net Gains,Spike Lee,Final,25-21,23-25,25-20
2026-09-22,7:00 PM,Riverside Park Court 2,Match,Sand Crabs,Block Party,Final,25-15,25-19,25-22
2026-09-29,7:00 PM,Riverside Park Court 1,Finals,Net Gains,Block Party,Final,25-16,25-19,
2026-09-29,7:00 PM,Riverside Park Court 2,Finals,Spike Lee,Sand Crabs,Final,25-23,21-25,25-22
2026-09-29,8:30 PM,Riverside Park Court 1,Finals,Net Gains,Spike Lee,Final,25-20,19-25,25-23
```

| Column                | Needed?      | What it means                                                                                                                                                                                      |
| --------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Date**              | Yes          | Best as `2026-09-08`. `9/8/2026` and `Sep 8` work too; you're asked about anything unclear.                                                                                                        |
| **Time**              | Yes          | `7:00 PM` or `19:00`. A bare `7:00` is refused, since it could be morning.                                                                                                                         |
| **Venue**             | No           | The venue and court together: `Riverside Park Court 1`. The venue's nickname works too: `RP Court 1`.                                                                                              |
| **Type**              | For playoffs | `Match` (or blank) for the regular season. `Exhibition` for a match that doesn't count in the standings or the playoff seeds. For a playoff game, **the bracket's name**, like `Finals` or `Gold`. |
| **Home**, **Away**    | Yes          | Team names, spelled the same way in every row and in the teams file.                                                                                                                               |
| **Status**            | No           | See below. Blank means final if there's a score, or still to play if there isn't.                                                                                                                  |
| **Set 1**, **Set 2**… | If played    | Each set's points, **home team first**: `25-20`. Leave sets that weren't played blank.                                                                                                             |

Other columns that work, if your file has them: **Court** (on its own, next to Venue), **Winner**, **Forfeited by**, and one
**Score** column holding every set (`"25-20, 18-25, 25-19"`, in quotes because of the commas).

**Status** can be:

| Status                           | Meaning                                                               |
| -------------------------------- | --------------------------------------------------------------------- |
| `Final`                          | Played. It needs a score.                                             |
| `Scheduled`                      | Not played yet. No score.                                             |
| `Home forfeit` or `Away forfeit` | **The side that forfeited**, so the other team wins. No score needed. |
| `Cancelled` or `Postponed`       | Didn't happen. No score.                                              |

### Sports with one score a game

Basketball, soccer and the like use **Home score** and **Away score** in place of the set columns:

```csv
Date,Time,Venue,Type,Home,Away,Status,Home score,Away score
2026-09-08,7:00 PM,Hilltop Gym Court 1,Match,Rim Reapers,Dunk Tank,Final,61,58
2026-09-15,7:00 PM,Hilltop Gym Court 1,Match,Dunk Tank,Rim Reapers,Scheduled,,
```

### An upcoming season

Same file, with the scores left empty or left out:

```csv
Date,Time,Venue,Type,Home,Away
2027-01-05,7:00 PM,Riverside Park Court 1,Match,Net Gains,Block Party
2027-01-05,7:00 PM,Riverside Park Court 2,Match,Spike Lee,Sand Crabs
```

Leave the playoffs out: the season's **Playoffs** page makes the brackets, and **Fill playoff seeds** fills them once the
regular season is done.

## 2. Teams file

```csv
Team,First name,Last name,Captain
Net Gains,Maya,Okafor,yes
Net Gains,Leo,Brandt,
Spike Lee,Priya,Nair,yes
Sand Crabs,Noor,Haddad,yes
Block Party,Owen,Vance,yes
```

| Column         | Needed? | What it means                                                                                 |
| -------------- | ------- | --------------------------------------------------------------------------------------------- |
| **Team**       | Yes     | The team's name, as in the schedule. A row with only a team adds the team with no players.    |
| **Division**   | No      | The team's division, for a season with two or more. It can be on any of the team's rows.      |
| **First name** | No      | The player's first name. One **Name** column (`Maya Okafor`) works instead of first and last. |
| **Last name**  | No      | The player's last name.                                                                       |
| **Captain**    | No      | `yes` for a captain, blank for everyone else. A team can have more than one.                  |

With divisions, the file looks like this:

```csv
Team,Division,First name,Last name,Captain
Net Gains,North,Maya,Okafor,yes
Spike Lee,North,Priya,Nair,yes
Sand Crabs,South,Noor,Haddad,yes
Block Party,South,Owen,Vance,yes
```

Two or more divisions in the file turn them on for the season, each with its own standings. With only one, they stay off and the preview
says so. A team in two divisions is an error.

Playoff seeds come from each division's standings. If the file has a playoff game between two divisions, they shared one playoff: 1st North,
1st South, 2nd North and so on. If none does, each division gets its own brackets, and "Finals" between two North teams is North's.

- Players you already have are matched by name. If it isn't sure, it asks whether it's the same person.
- **Emails and phone numbers aren't read from this file.** Add them with **Import players** on the Players page: First name, Last name,
  Email, Phone.

## Playoffs

Playoff games are rows in the **schedule** file. What makes a row a playoff game is its **Type**: the name of its bracket.

**First, set up the brackets** on the league's **Playoffs** page: their names, how many teams, single or double elimination, and
which seeds go in each. For the example above, that's one bracket called **Finals**, single elimination, seeds 1 to 4, best of 3.
If the league has no bracket with that name, those games are left out, and the preview says so.

**Then give every playoff game its own row.** You don't write the round or the seeds:

- **Seeds** come from the regular-season standings in the file.
- **The game** is worked out from who played whom, in date and time order. In the example, 1 plays 4 and 2 plays 3 at 7:00,
  then the two winners play at 8:30.

### More than one bracket

Use each bracket's name:

```csv
Date,Time,Venue,Type,Home,Away,Set 1,Set 2,Set 3
2026-12-01,7:00 PM,Riverside Park Court 1,Gold,Net Gains,Block Party,25-16,25-19,
2026-12-01,7:00 PM,Riverside Park Court 2,Silver,Dig It,Ace Ventures,25-23,21-25,25-22
```

- With Gold for seeds 1 to 4 and Silver for 5 to 8, a smaller season skips or shrinks the brackets it can't fill.
- **Double elimination:** use the same bracket name on every game, including the losers' side. If the final had a second,
  deciding game, give it its own row with a later time.
- **Naming the round** is optional, but helps if two games could be mixed up: `Gold Semifinals`, `Semifinals`, `Third place`.
- **Only know who won?** For a sport played in sets, write `1-0` (home won) or `0-1` (away won) as Set 1.
- **Teams not known yet:** rows with `TBD` or a blank team are left out.

### If the playoffs don't fit

The preview shows the filled brackets before you save. If the games don't match the seeds from the standings (say a tie was broken
by hand), it asks what to do: use the seeds the games show, when they can be worked out, or import without that bracket's
scores. If teams were tied, it may ask what order they were seeded in.

## Before you export from a spreadsheet

- **Format the score columns as plain text first.** Otherwise a spreadsheet can turn `15-11` into a date.
- Put sets' points, not sets won: `25-20`, not `2-1`.
- Leave byes out, or write `Bye` as the team; those rows are skipped.
- Remove extra columns you don't need. The preview lists any it didn't use.
- Limits: 1,000 games, 100 teams, 1,500 players and 250 KB a file.

## Good to know

- **It always makes a new season.** To add games to a season you already have, use **Import schedule** on its Schedule page (it
  brings in regular-season games only, without scores).
- If the last game is in the past, the season goes straight to **Past seasons**.
- A venue or court you don't have yet can be added during the import, by an organization admin.
