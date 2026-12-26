# Database migrations (`supabase/migrations`)

- **Never edit one that's on `main`:** it has run on the live database. Fix it with a new one.
- **A new one's number is later than every other's.** They're ahead of today's date, so look at the last file, not the clock.
- **Re-creating a function?** Start from its latest version (search every file for its name), and keep its grants and `search_path`.
- Row-level security on every table; an index on every foreign key used in joins or filters. Contact info is never readable by the public.
- A new function is revoked from `public` and `anon` unless visitors need it. A `security definer` one checks who is asking itself.
- A change to several rows goes through one function: one transaction, one "changed" message.
- **The site goes live about a minute before the migration.** Code has to cope with a missing column, function or table (`PGRST204`, `PGRST202`, `PGRST205`).
- Run `npm run db:test`. New behavior gets a test in `supabase/test/`.
- How the data fits together: `docs/spec/database.md`.
