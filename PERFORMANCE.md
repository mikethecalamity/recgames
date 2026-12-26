# RecGames: live-load rules

**Decision (Dec 20, 2026): RecGames is plain pages, with no live updates.** Performance matters less than in RecDraft.
The live-update machinery below (the "changed" trigger is already in the database) is kept for reference in case a
live feature comes back; don't build the screens' side of it without asking.

**One exception (Mike, Dec 23, 2026): a ref's link page on a playoff night** (`src/app/s/[token]/follow.tsx`), because one ref's score
sets the teams of another's next game. It hears the "changed" message and also reloads every 15 seconds while it's on screen. That's a
handful of refs, one or two nights a season; don't copy it to pages many people open.

RecDraft's first live draft took its database down (up to 93% of requests failed) because every screen did its own
work on every change. These are the rules that fixed it, for RecGames' game nights: several leagues at once, public
standings on TVs, refs saving scores from phones. Read RecDraft's `PERFORMANCE.md` for the full story.

## How a live page stays fresh

1. One database function saves the change in one transaction (`save_match_result`, `save_schedule`, `save_brackets`).
2. A trigger (`notify_event_changed`) sends one short "changed" message on Realtime broadcast to `event:<id>`,
   stamped with the transaction time. No data on it.
3. Each screen waits (signed out: 0; signed in: random 0–0.6 s), then asks `/api/event-version?at=<stamp>`. Same
   address for everyone, so Vercel's cache answers once per change. Follow-up check at 2.5 s; 20 s safety net.
4. Only screens that are behind reload. Each view (visitor or admin) is built once per change and cached; private
   extras are added per person.

## Rules

1. No polling, no table listeners (`postgres_changes`).
2. Shared view cached once; private data added per person, never in the shared copy. Cached code can't read
   cookies or headers.
3. Answer first: actions save and reply without rebuilding the page.
4. Multiply any per-screen lookup by open screens (20+ on a game night) before adding it.
5. Check sign-ins locally with `getClaims`, not `getUser`; in the browser, `getSession`. Nothing that loads on every page
   (theme switcher, footer, public season page) may call Supabase's sign-in service.
6. 10 s timeouts; never cache a failure; stay up offline and catch up on reconnect.
7. Standings are worked out from results in `src/lib` when the shared view is built, not per screen.
8. Don't run real events on the Free plan: Pro with Micro (1 GB) at rest, Small (2 GB) for busy nights.
9. Load-test a game night before real use; never push during an event.
10. Remove every subscription, timer and listener on unmount and on reconnect; never add one per render.
11. Reconnect with a growing, random wait (1 s, 2 s, 4 s… up to 30 s), then catch up with one version check.
12. Collapse a burst of "changed" messages with one stamp into one check; throttle anything that fires often.

## CPU time (Dec 25, 2026)

Vercel's free plan has 4 hours a month of "Fluid Active CPU" for RecGames and RecDraft together. It ran out on Dec 25 and both sites were
turned off (402) until Mike moved to Pro. What Vercel's own numbers showed:

- **Most of it was RecDraft's test drafts** (Dec 12 to 20): about 48,600 uncached requests, against RecGames' 15,100.
- **The scorecard timer** called the site every minute: about 170 ms each time, over 2 hours a month with nobody there. Now the database
  checks first (`scorecards_due`), so the site is only called around game times.
- **Two thirds of page requests were links loaded ahead of time**, most of them the footer's on every page, each waking the proxy
  (10 to 20 ms). The footer's no longer are, and the proxy skips pages loaded ahead and visitors who aren't signed in.

Rules:

1. Anything that runs on a timer costs money when nobody is there. Let the database decide first, and call the site only when there's work.
2. Links on every page, or in long lists, get `prefetch={false}`.
3. Measure before fixing. In Vercel: Observability, or its metrics `vercel.function_invocation.function_cpu_time_ms` and
   `vercel.middleware_invocation.function_cpu_time_ms` by route (the last 30 minutes), and `vercel.cdn_request.count` for longer.
4. Load tests use the monthly allowance too. Run them on a local or test setup.

## The privacy rules (Dec 26, 2026)

Row-level security ran several small `sql` functions for every row, and Postgres planned each again every time. Fixed in
`20261228250000_fast_rules.sql`; the rule for new ones is in `supabase/CLAUDE.md`. On a local database with BVLA-sized seasons:

| Read, as an admin         | Before | After   |
| ------------------------- | ------ | ------- |
| A season's games and sets | 44 ms  | 1.0 ms  |
| 300 players               | 15 ms  | 0.07 ms |
| A season's rosters        | 2.6 ms | 0.06 ms |

To look for the next one: `extensions.pg_stat_statements` by `total_exec_time`, and compare the same read with and without the rules.
