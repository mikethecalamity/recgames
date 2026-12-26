# Game rules: schedules, standings, brackets, scorecards

- **Pure functions only.** No database, network or React code here. Callers load the data and pass it in.
- **Everything has a test** beside it (`npx vitest run --dir src <name>`). Made-up names only: Riverside Park, Net Gains.
- **Same setup and seed, same schedule.** Use the `rng` passed in, never `Math.random()`, and pass the time in too.
- **Changing the generator's rules or weights?** Compare before and after over several seeds, and check that seasons the change isn't
  about get the same schedule as before.
- What the rules are and why: `docs/spec/schedule.md`, `playoffs.md`, `scorecards.md` and `divisions.md`.
