# Pictures for the help page

`bash tools/help-shots/run.sh` retakes every picture of `/help/admin`, light and dark. It runs the real app on a throwaway local database
with a made-up league (`seed.py`, `more.sql`), signed in through a stand-in for Supabase (`gate.mjs`), so it touches nothing real.
`run.sh serve` takes no pictures: it prints a sign-in link and leaves the app running to look around, until Ctrl+C.

A new picture: add a line to `X` in `shoot.mjs`, run it, then use its name in `src/lib/admin-guide.ts`. The dates in `seed.py` are fixed
(Winter 2027, four nights played), so move them once those nights are far in the past. Never put real names in it.
