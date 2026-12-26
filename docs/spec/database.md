# Data and database

How things relate, who may read what, and the database functions. Part of the spec: start at `SPEC.md`.

## Hierarchy

```
Organization      ("multiple leagues", phone/email rule, private)
 ├─ Player        (+ private contacts; + conflict rules "never at the same time")
 │   └─ Official  (a ref; non-playing refs are players who aren't on a team; adding a new one needs a phone, email optional)
League            (sport, time zone, privacy, who enters scores, tiebreaker order, set format and scoring)
 ├─ Venue ─ Court (zero or more; a park has none)
 └─ Season ─ Team ─ roster (captain flag)
     └─ Event     (what's played; a season has one, tournaments later have none)
         ├─ Time slots, courts used, nights (with blackouts, playoff nights)
         ├─ Scheduling rules (schedule_rules), team requests (preferred byes, early/late), team conflicts
         ├─ Matches ─ sets
         ├─ Brackets (linked through match feed pointers; best of N per bracket)
         ├─ Ref assignments (season, court, night, match)
         └─ Links (captain, player, ref)
```

## Database (`supabase/migrations`)

- Privacy settings (organization; a league may follow or override each, nothing per season): captains see phone,
  email or both (default both); captains see all players, or their own team plus the other captains (default); public
  pages show last names or last initials (default: initials, for anyone who isn't a league admin or captain). Captains
  see contacts on their personal link as soon as people are on a roster; player and ref links never do. The public and
  signed-in strangers can't read player rows at all: names come from `public_roster`.
- RLS on every table. The public reads public leagues and seasons; private ones are admins only. Contact info,
  conflict rules, team requests, links and the activity log are admins only.
- `save_schedule`, `save_brackets` and `save_match_result` each do their work in one transaction. Results can't be
  changed by plain updates, even by admins. `save_match_result` totals the sets, decides the winner, moves teams on
  in brackets (or back, when a result is corrected before the next game starts), turns the reset final on or off, and
  logs admin changes.
- Captain, player and ref links are checked on the server, which then calls `save_match_result` with the secret key;
  for those saves the database checks again under the match lock. Disputes (`score_disputes`) are decided by
  `decide_dispute`.
- Every change to matches, sets, nights, brackets, ref assignments, teams and events sends one "changed" message per
  transaction on topic `event:<id>`.
- `npm run db:test` applies the migrations to a throwaway local Postgres and runs `supabase/test/*.test.sql`.

## Server actions and routes

- **Check who is asking first:** `requireLeagueAdmin` for admin work, or the link token (captain, player, ref) looked up on the
  server. A link never signs anyone in as an admin.
- **Check every input** (types, ranges, ids that belong to this league or season) before touching the database. Never trust ids from
  the browser.
- **Session client by default** (row-level security). The secret-key client only after the check above, never in browser code.
- **Rules go in pure functions** in `src/lib`, with tests, not in the action.
- **Answer first:** save and reply without rebuilding the page; heavy work goes in `after()`.
- Never read private data (contacts, other teams' links) into a shared or cached view.
