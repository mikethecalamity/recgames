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

## Auth and email setup

Do this in the Supabase dashboard (RecGames project) before inviting anyone.

**1. URL configuration:** Authentication → URL Configuration

- Site URL: `https://www.recgames.app`
- Redirect URLs: `https://www.recgames.app/**`, `https://recgames.app/**`, and `http://localhost:3000/**` for local work

**2. Email templates:** Authentication → Emails → Templates. Paste each file from `supabase/email-templates/` into its
template and set the subject from the comment at the top of the file: Confirm signup (`confirm-signup.html`), Invite user
(`invite.html`), Magic link (`magic-link.html`), Change email address (`change-email.html`), Reset password
(`reset-password.html`), Reauthentication (`reauthentication.html`). Their links go to `/auth/confirm`, which logs the
right person in on the server, so they work on any device.

**3. Custom SMTP (needed to email anyone):** Supabase's built-in email only reaches your Supabase team and is capped at a
few an hour. Connect Resend under Authentication → SMTP Settings, and set `RESEND_API_KEY` (and `EMAIL_DOMAIN`, default
`mail.recgames.app`) for the emails the app sends itself.

Site admins: list your email in `SITE_ADMIN_EMAILS`. Others are invited from /system and need a phone number, a login in
the last 24 hours and an emailed code.

## Checks

- `npx prettier --print-width 140 --write <files>`
- `npm run -s typecheck`, `npm run -s lint`
- `npx vitest run`: engine tests
- `npm run db:test`: migrations and database tests (needs Postgres 15+ installed locally)
