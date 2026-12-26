# How screens look and work

Read before building or changing any screen. Part of the spec: start at `SPEC.md`.

## Screens

- **Light and dark:** a sun and a moon in the footer, as in RecDraft; follows the device until one is picked (Mike, Dec 23).
- **Phone first**, checked at 380px, with dark mode. Plain Tailwind, neutral grays, one emerald accent; amber means "needs a
  look", red is for errors and deleting.
- **Dashboards are tiles.** No tab bars on admin screens; a back link goes up. Each tile sums up what's inside and flags
  what needs fixing.
- **Say little.** One short line of help, only where it's needed; longer explanations go behind an ⓘ tip. Say what to
  do next, not how it works inside.
- **Settings save as you go**, with a "Saved" note. The schedule's games don't: a wrong move there touches everyone's
  season, so it has Save and Discard, and a warning before leaving with unsaved changes.
- **Undo rather than "Are you sure?"** where a delete can wait (RecDraft's trash can with Undo).
- **Option cards** (`option-card.tsx`) when each choice needs a line to explain it: sponsors, who gets a scorecard (Mike, Dec 26). Never a
  chip with loose text beside it.
- **Chips** for a few short choices, dropdowns for many, side by side when they fit. Weekdays are two letters, in one row.
- **Inherit until changed:** organization → league → season. A season shows the league's value and a way back to it.
- **Buttons in a list stay in the same place on every row**; long names wrap instead. A game's lock is just an icon: a green button with a
  closed lock, or an outlined one with an open lock.
- **Two things to compare sit side by side** on desktop and become tabs on a phone: games and checker, schedule and
  standings.
- **Teams are listed alphabetically** everywhere; standings go by rank.
- **Ask, don't guess:** imports match names loosely, ask about anything unsure, and show a preview before saving. Every
  question is a row of one layout (`match-row.tsx`: stacked on a phone, two columns past it), and players matched by exact
  name fold into one line (Mike, Dec 23).
- **Show problems, don't block:** the checker and flags warn; only impossible schedules (a team or court booked twice)
  are errors. When every game in a clash is locked, the warning says so and to unlock one and press **Improve**; if any of
  them is unlocked it says nothing extra, since Improve can move that one (Mike, Dec 22).
- **Byes** (Mike, Dec 23): each week of the public schedule ends with "Bye: Team 1, Team 2", the teams without a game that
  week. Not in the playoffs or on a week off.
- **Brackets** look like LeagueLobster's: game cards with court and time, score boxes with the winner in green, the
  loser struck through, and placeholders ("1st seed", "Winner of game 3") until teams are known.
- Every button, and links and file pickers that look like one, flashes a green ring and sinks in when pressed (`globals.css`,
  one rule for the whole site; Mike, Dec 22 and 23), and buzzes the phone (`press-buzz.tsx`; Mike, Dec 23). Android only: iPhones don't let
  websites buzz.

- **Lists with an order** (Mike, Dec 23; `sortable.tsx`): drag them, or use the arrows. With a mouse it's immediate; on a phone, hold for
  0.3 s until it buzzes (iPhones don't buzz), like RecDraft's queue. Tiebreakers, standings columns, the scheduler's rule order, custom
  pages, sponsors and venues.
- **Settings that follow the level above** (Mike, Dec 23) can always go back to it: "Same as the league" on a season (scorecards,
  standings, columns, match format, playoffs, logo, sponsors), "Same as the organization" on a league (privacy, logo, sponsors). Two are
  a season's own copy, made when it starts, so later changes on the league don't reach them: its venues ("Same as the league" copies
  them again) and the Scorecards on/off switch.

## Building one

- Find RecDraft's version first and copy it ("RecDraft is the model" in `SPEC.md`), then two or three pages here like it.
- Use what's in `src/components` before writing your own.
- Outline icons, never filled and never emoji: `icon.tsx`, the same file as RecDraft's (Mike, Dec 26). A new one comes from Lucide, added to
  both. ★ ✓ ✕ ✎ are fine as text. Labels are in sentence case, not capitals, except small
  badges and the public schedule's dates and tags (FINAL, LIVE). Dark mode on every element.
- Show work in progress at once ("Saving…"), and say so when the connection drops.
- Short labels in sentence case. No "please", no "successfully".
- Server Components by default; `"use client"` only where state or events need it.
