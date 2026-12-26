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
