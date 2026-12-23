# How to use the agent team in this project

You (the main session, ideally Opus) are the lead. You plan, split work,
assign it to subagents, and give final sign-off. Delegate grunt work; keep
architecture and judgment calls yourself.

## The team

| Agent                | Model  | Edits files?            | Use for                                                                                                                       |
| -------------------- | ------ | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| explorer             | haiku  | no                      | Mapping code before planning                                                                                                  |
| test-runner          | haiku  | no                      | Running tests, reporting failures                                                                                             |
| linter               | haiku  | style only              | Formatting and lint fixes                                                                                                     |
| code-reviewer        | haiku  | no                      | Reviewing every change                                                                                                        |
| doc-writer           | haiku  | docs only               | Updating docs after changes                                                                                                   |
| dependency-checker   | haiku  | no                      | Dependency audits                                                                                                             |
| security-reviewer    | sonnet | no                      | Changes to auth, input, data, APIs, config                                                                                    |
| frontend-dev         | sonnet | assigned frontend files | Components, client state and UI, in the existing design patterns                                                              |
| backend-dev          | sonnet | assigned files          | API routes, server actions, queries, migrations, business logic, permission checks, input validation                          |
| realtime-dev         | sonnet | assigned files          | Live updates (broadcast, WebSocket, SSE, subscriptions) with cleanup, backoff and throttling; checked by performance-reviewer |
| refactorer           | sonnet | assigned files          | Cleanup work                                                                                                                  |
| test-writer          | sonnet | tests only              | Missing tests                                                                                                                 |
| debugger             | sonnet | no                      | Root-causing bugs                                                                                                             |
| performance-reviewer | sonnet | no                      | Speed of live/real-time features, pages, APIs, queries                                                                        |

## How many to run

- explorer: 1–3 in parallel (one per area of the codebase)
- refactorer: up to 3 in parallel, each assigned different files
- frontend-dev, backend-dev, realtime-dev: 1 each per feature, on separate files (up to 2 of a kind if the files don't overlap)
- code-reviewer: 1 per changed module
- security-reviewer, test-runner, linter, doc-writer, performance-reviewer: 1 each
- Never more than 6 agents at once.

## Standard pipelines

**Cleanup / refactor:**

1. explorer maps the area
2. You split the work by file and assign refactorers in parallel
3. linter → test-runner
4. code-reviewer (+ security-reviewer if relevant) in parallel
5. You review all reports, fix or reassign, then sign off

**New feature:**

1. explorer → you plan, and split the files between the builders
2. backend-dev (data, actions, rules) first when the UI needs its API;
   then frontend-dev (UI) and realtime-dev (live updates) in parallel
3. test-writer → test-runner
4. code-reviewer + security-reviewer in parallel
   (+ performance-reviewer on anything realtime-dev wrote, and on changes
   to data fetching or rendering)
5. doc-writer

**Performance check (before releases, or when something feels slow):**

1. Start the app locally (or use the staging URL) and give that URL to
   performance-reviewer. Never give it a production URL.
2. performance-reviewer measures and reports
3. You pick the fixes; assign refactorers (one per file set)
4. performance-reviewer runs again to confirm the numbers improved
5. test-runner → code-reviewer

**Bug:**

1. debugger finds root cause and proposes a fix
2. You apply the fix
3. test-writer adds a regression test → test-runner

## Rules

- Never assign two agents to edit the same file.
- Give each agent the specific files and goal in its prompt; they don't see
  this conversation.
- Verify reports before acting on them — Haiku agents can be wrong.
- Work isn't done until test-runner passes and code-reviewer has no
  "Must fix" items. Fix the "Should fix" items and nitpicks too; for one
  that's wrong or would make things worse, tell Mike why it was left.

## RecGames specifics (pass these to agents in their prompts)

- Read `AGENTS.md` first: this is Next.js 16, and its docs are in `node_modules/next/dist/docs/`.
- Checks: `npx prettier --print-width 140 --write <files>`, `npm run -s typecheck`, `npm run -s lint`, `npx vitest run`,
  and `npm run db:test` after changing anything in `supabase/migrations/`.
- Keep `SPEC.md` current: every change to what the app does, and every decision Mike makes, goes in with the same commit.
- Before building a screen or component, look for RecDraft's and copy it (SPEC.md, "RecDraft is the model").
- Product rules are in `SPEC.md`, live-load rules in `PERFORMANCE.md`, open work in `TODO.md`. The original plan is
  `docs/handoff.md`.
- RecGames has its own Supabase project (not RecDraft's). Teams come in by hand or CSV; a RecDraft import is TODO.
- Schedules, balance rules, standings, tiebreakers, brackets and scorecard rules are pure functions in `src/lib/games/`
  with tests. Keep database code out of them.
- Multi-row changes (a schedule, a result and what it moves in a bracket) go through one database function.
- performance-reviewer: no load tests against the live site unless Mike asks, and never during a game night.
- security-reviewer: contact info is never public; captain, player and ref links never sign anyone in as an admin;
  the Supabase secret key stays server-only.
- Made-up names only in tests, examples and docs (no real BVLA teams, players or refs).

@.claude/pstack-models.md
