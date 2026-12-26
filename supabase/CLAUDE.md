# Database migrations (`supabase/migrations`)

- **Never edit one that's on `main`:** it has run on the live database. Fix it with a new one.
- **A new one's number is later than every other's.** They're ahead of today's date, so look at the last file, not the clock.
- **Re-creating a function?** Start from its latest version (search every file for its name), and keep its grants and `search_path`.
- Row-level security on every table; an index on every foreign key used in joins or filters. Contact info is never readable by the public.
- **A rule on a table with many rows asks once per query, not once per row:** `event_id in (select private.visible_events())`, or
  `visible_seasons`, `staff_orgs`, `admin_leagues`. Helpers that rules call are `plpgsql`, never `sql`: Postgres plans a nested `sql` one
  again for every row. Change who may see something in both the list and its one-at-a-time twin (`event_visible`, `season_visible`,
  `is_org_staff`, `is_league_admin`); `fast_rules.test.sql` compares them.
- Never read `pg_timezone_names` in something that runs often: it opens every time zone file, 0.3 seconds.
- A new function is revoked from `public` and `anon` unless visitors need it. A `security definer` one checks who is asking itself.
- A change to several rows goes through one function: one transaction, one "changed" message.
- **The site goes live about a minute before the migration.** Code has to cope with a missing column, function or table (`PGRST204`, `PGRST202`, `PGRST205`).
- **Looking at the live database:** one plain `select`, `with` or `explain` runs without asking Mike, read-only
  (`.claude/hooks/read-only-sql.mjs`). Everything else asks: changes, comments, quoted names, functions not on its list, private tables. A new table with
  contact info, links or codes goes on its `PRIVATE` list.
- Run `npm run db:test`. New behavior gets a test in `supabase/test/`.
- How the data fits together: `docs/spec/database.md`.
