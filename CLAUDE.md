# How to work on this project

You (the main session) plan, build, and give final sign-off. The rules you need are in the project's files, next to what they're
about. The agents are fresh eyes on a finished change.

## Where the rules are

| File                      | What's in it                                                           |
| ------------------------- | ---------------------------------------------------------------------- |
| `SPEC.md`                 | The main rules, and which `docs/spec/` file covers the topic you're on |
| `docs/spec/design.md`     | Read before building or changing a screen                              |
| `docs/spec/database.md`   | How the data fits together, and rules for server actions and routes    |
| `src/lib/games/CLAUDE.md` | Schedules, standings, brackets, scorecards                             |
| `supabase/CLAUDE.md`      | Database changes                                                       |
| `PERFORMANCE.md`          | Anything that keeps an open page fresh                                 |

If `codegraph` is installed (`.codegraph/` is there), use it before changing shared code: `codegraph impact <name>` shows what a change
reaches, `codegraph affected <file>` which tests to run. It updates itself at the end of every turn (`.claude/settings.json`); after
changing code in the same turn, run `codegraph sync -q` first. It doesn't know the SQL in `supabase/`, and for "how does this work" plain search
finds more.

## The reviewers

None of them edits files, except docs-keeper, which edits only docs.

| Agent                | Model  | Use for                                                             |
| -------------------- | ------ | ------------------------------------------------------------------- |
| code-reviewer        | haiku  | Every change                                                        |
| security-reviewer    | sonnet | Changes to auth, input, data, APIs, config                          |
| performance-reviewer | sonnet | Live updates, data fetching, rendering, slow pages, APIs or queries |
| test-runner          | haiku  | Running tests and reporting failures                                |
| docs-keeper          | sonnet | Every change, last: fixes the docs it made wrong                    |

Run the ones a change needs side by side, one code-reviewer for each changed module, never more than 6 agents at once.

## How work goes

**Feature or cleanup:** read the topic's spec → build it with its tests → checks → reviewers → fix what they found → docs-keeper → commit it
all together.

**Bug:** reproduce it and find the root cause, look for the same mistake elsewhere, fix it, and add a test that would have caught it.

**Performance check** (before releases, or when something feels slow): start the app locally (or use the staging URL) and give that
URL to performance-reviewer, never a production one. Fix what matters, then have it measure again to confirm the numbers improved.

## Rules

- Never let two agents edit the same file.
- Give each agent the specific files and goal in its prompt; they don't see this conversation.
- Verify reports before acting on them. Haiku agents can be wrong.
- Work isn't done until the tests pass and code-reviewer has no "Must fix" items. Fix the "Should fix" items and nitpicks too; for one
  that's wrong or would make things worse, tell Mike why it was left.

## RecGames specifics (pass these to agents in their prompts)

- Read `AGENTS.md` first: this is Next.js 16, and its docs are in `node_modules/next/dist/docs/`.
- Checks: `npx prettier --print-width 140 --write <files>`, `npm run -s typecheck`, `npm run -s lint`, `npx vitest run`,
  and `npm run db:test` after changing anything in `supabase/migrations/`.
- Keep the spec current: every change to what the app does, and every decision Mike makes, goes in its topic's file under `docs/spec/`
  (or `SPEC.md`, if it applies everywhere) with the same commit.
- Before building a screen or component, look for RecDraft's and copy it (SPEC.md, "RecDraft is the model").
- Product rules are in `SPEC.md` and `docs/spec/`, live-load rules in `PERFORMANCE.md`, open work in `TODO.md`. The original plan is
  `docs/handoff.md`.
- RecGames has its own Supabase project (not RecDraft's). Teams come in by hand or CSV; a RecDraft import is TODO.
- Schedules, balance rules, standings, tiebreakers, brackets and scorecard rules are pure functions in `src/lib/games/`
  with tests. Keep database code out of them.
- Multi-row changes (a schedule, a result and what it moves in a bracket) go through one database function.
- performance-reviewer: no load tests against the live site unless Mike asks, and never during a game night.
- security-reviewer: contact info is never public; captain, player and ref links never sign anyone in as an admin;
  the Supabase secret key stays server-only.
- Screenshots shown to Mike are always in dark mode (Mike, Dec 26); still check light mode yourself.
- Made-up names only in tests, examples and docs (no real BVLA teams, players or refs).

@.claude/pstack-models.md
