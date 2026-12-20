# BVLA scheduler (reference)

How BVLA's season schedule was built before RecGames: a playbook and a CP-SAT solver (Python, `ortools`) that meets
the rules one at a time in priority order, plus a script that checks a result independently. Kept here as the spec
for RecGames' schedule generator (`src/lib/games/`), which has to meet the same rules, in the same order, inside the
app. The two team names in the playbook's CSV example are made up.

- `bvla_schedule_playbook.md`: the rules in priority order, how a season is set up, the LeagueLobster CSV
- `bvla_scheduler_solve.py`: the solver (one stage per rule, each stage locks in the best value found)
- `bvla_scheduler_verify.py`: independent checks of a result

Rules added since, from signups and registrations (softest of all, never promised): preferred bye weeks and
preferred early or late games, for the season or a given night. They're stored in `team_requests`.
