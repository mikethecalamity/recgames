# RecGames

Schedules, standings and brackets for rec leagues. The sister app to [RecDraft](https://recdraft.app): draft the
teams there, play the games here.

See [SPEC.md](SPEC.md) for what's built, [TODO.md](TODO.md) for what's next, [docs/handoff.md](docs/handoff.md) for
the plan and decisions, and [CLAUDE.md](CLAUDE.md) for how the agent team works on it.

## Project layout

| Path                          | What's there                                                                                                                                         |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/games/`              | The season engine: round robin, night placement, clash checks, sets, standings, brackets, scorecard rules, CSV import. Pure TypeScript, fully tested |
| `supabase/migrations/`        | Database schema, row-level security and the save functions                                                                                           |
| `supabase/test/`              | Database tests on a throwaway local Postgres                                                                                                         |
| `src/app/`, `src/components/` | Next.js pages and shared UI (from RecDraft's design system)                                                                                          |
| `docs/bvla-scheduler/`        | BVLA's scheduling playbook and solver, the spec for the schedule generator                                                                           |

## Getting started

1. `npm install`
2. Copy `.env.example` to `.env.local` and fill in the RecGames Supabase project's keys.
3. Apply the schema: `npx supabase link`, then `npx supabase db push`.
4. `npm run dev`

## Checks

- `npx prettier --print-width 140 --write <files>`
- `npm run -s typecheck`, `npm run -s lint`
- `npx vitest run`: engine tests
- `npm run db:test`: migrations and database tests (needs Postgres 15+ installed locally)
