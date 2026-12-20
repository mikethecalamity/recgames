# Supabase

The RecGames database: migrations, database tests, and the local CLI config.

- `migrations/`: schema changes, applied in order. Pushing to `main` deploys new migrations to the RecGames project
  through Supabase's GitHub integration (working directory `.`, production branch `main`). Never edit a migration that
  has been applied; add a new one.
- `test/`: `npm run db:test` applies every migration to a throwaway local Postgres and runs the SQL tests.
- `config.jsonc`: settings for a local stack (`supabase start`). Its URLs are local; the production Auth settings
  (site URL `https://recgames.app` and redirect URLs) are set in the Supabase dashboard.

Commit this folder, but leave out local CLI state (`.temp/`, `.branches/`) and any file with secrets.
