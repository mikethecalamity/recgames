# BVLA schedule playbook

How to build a BVLA season schedule from start to finish. Follow this every season unless the commissioner says otherwise. Last used for Spring 2027 (built December 2026).

## League format

- 8 teams, labelled Team1 to Team8 while scheduling. Real team names are mapped on only at the very end.
- Tuesday nights, 4 games a night: 6:30 PM and 8:00 PM, on Court 1 and Court 2.
- Each team plays exactly once a week.
- Division name in the CSV: BVLA.

## Start of season: what to collect

Ask for these before building (a setup form works well):

1. Season name (e.g. Spring 2027)
2. First game date
3. Weeks of play (usually 14 in spring, 12 in fall)
4. Skip dates (e.g. 3/16/2027). The week after a skip date keeps the next week number.
5. Week 1 lineup (matchups, times and courts)
6. Final week rule (default: mirror of week 1)
7. The team pair that can't play at the same time (changes every season)
8. Any date-specific time requests (e.g. "Team2 at 6:30 on 9/15"), in priority order
9. Real team names in Team1 to Team8 order (can come at the end)

Use Team1 to Team8 for every rule and constraint. Never apply names until the schedule is final.

## Rules in priority order

Nothing lower on the list may break anything above it.

### Hard (must hold)

1. Each team plays exactly once per week, 4 games a night across the 4 slots.
2. Strict round robin: every team plays all 7 opponents once before any rematch.
   - 14 weeks: weeks 1–7 are one full round robin, weeks 8–14 a second, so every pair meets exactly twice.
   - 12 weeks: weeks 1–7 full round robin, then 5 weeks of rematches, so each team skips 2 rematches.
3. Week 1 matchups are locked.
   - The default layout is used unless the team-pair rule needs the alternate.
   - Spring 2027 default: 6:30 C1 T1 vs T2 · 6:30 C2 T3 vs T4 · 8:00 C1 T5 vs T6 · 8:00 C2 T7 vs T8.
   - Spring 2027 alternate: 6:30 C1 T1 vs T2 · 6:30 C2 T5 vs T6 · 8:00 C1 T3 vs T4 · 8:00 C2 T7 vs T8.
   - Matchups never change in week 1 or the final week; only times and courts may.
   - Between the default and the alternate, any team pair can be kept apart.
4. The final week is the exact mirror of week 1: same matchups with time, court and home/away all flipped.
   - Example: 6:30 C1 Team1 (home) vs Team2 becomes 8:00 C2 Team2 (home) vs Team1.
5. Dates are weekly on Tuesday, skipping any listed skip dates.

### Medium

1. Time split (high): every team gets exactly half its games at 6:30 (7/7 over 14 weeks, 6/6 over 12).
2. Court split: every team gets exactly half its games on Court 1.

### Soft, in order

1. Team-pair rule: the named pair never plays at the same time unless they're playing each other. Spring 2027 pair: Team2 and Team3. Fall 2026 pair: Team5 and Team7.
2. Time streaks: no team in the same time slot more than 2 weeks in a row. After that, minimize back-to-back same slots. Alternating every week is the ideal.
3. Court streaks: the same as #2, for courts.
4. Home/away split: half home, half away for every team.
5. Date-specific time requests, if any, in the order given (e.g. Set 1 above Set 2).

## How to build it

1. Use the CP-SAT solver script saved in this project as `claude/bvla_scheduler_solve.py`. It needs ortools (`pip install ortools`).
   - It solves one rule at a time in the priority order above, locks in the best value, then moves on.
   - Each stage starts from the previous stage's solution.
2. Edit the top of the script for the season:
   - `DATES`: one entry per week of play, as MM/DD/YYYY, skip dates already removed.
   - `DEFAULT` and `ALT`: the week 1 layouts, as slot → (home, away). Slots are 0 = 6:30 C1, 1 = 6:30 C2, 2 = 8:00 C1, 3 = 8:00 C2.
   - The script assumes 14 weeks (two full round robins) and a 7/7 split. For 12 weeks, change the second round-robin constraint to "each pair at most once in weeks 8–12" and the split targets to 6.
   - Date-specific time requests aren't built in yet. Add them as a soft objective before home/away.
3. Run: `python3 bvla_scheduler_solve.py <pairA> <pairB> <seconds per stage> result.json`
   - Example: `python3 bvla_scheduler_solve.py 2 3 150 run1.json`
   - Use `0 0` if there's no team pair.
   - Optional: `SEED=run1.json STAGE_TL="time_back_to_backs=600"` reruns starting from an earlier result with more time on one stage.
4. Check the result with `claude/bvla_scheduler_verify.py`: `python3 bvla_scheduler_verify.py result.json Team2 Team3`
   - Update the week 1 layouts and week count at the top of this script too, to match the season.
   - It independently checks every hard rule, the week 1 layout and mirror, the pair rule, each team's splits and streaks, and the league-wide back-to-back totals.
5. Report the results to the commissioner in priority order, and say plainly where a rule isn't perfect and why.

### Spring 2027 benchmark

- Hard and medium: all met, every team 7/7 on time and court.
- Team pair: no clashes (Team2 and Team3 only share a slot when they play each other).
- Time: no 3-week streaks; 20 back-to-backs league-wide, against a proven floor of 18.
- Courts: no 3-week streaks; 28 back-to-backs.
- Home/away: 7/7 for every team.
- A longer second pass did not beat the first. Always keep whichever run ranks best on the priority list, not the latest one.

## CSV format for LeagueLobster

```csv
Date,Time,Venue,Home,Away,Week,Division
01/05/2027,18:30:00,Court 1,Sand Storm (Ava),Net Gains (Ben),1,BVLA
```

- Times are 24-hour: 6:30 PM = 18:30:00, 8:00 PM = 20:00:00. (06:30:00 is wrong.)
- Dates are MM/DD/YYYY with the season's real year.
- Sort by week, then time, then court.
- Team names must match LeagueLobster exactly, including the captain in parentheses.
- File name: `bvla_<yyyy><s|f>_schedule.csv`, e.g. `bvla_2027s_schedule.csv`. Save a copy to this project.
- Send only the final named version to the commissioner, to avoid two download cards with the same name.

## Importing into LeagueLobster

1. In the season's Schedule Maker, click Import Games (below the Generate Schedule buttons).
2. Choose the CSV and click Upload & Import.
   - Claude can't attach a file it made from the Chrome side panel, so the commissioner picks the file.
3. Check:
   - The success banner says "56 games imported" (14 weeks) or "48 games imported" (12 weeks).
   - The Teams list still has exactly 8 teams. Extra teams mean a name mismatch.
   - Every game on the page matches the CSV.
   - Skip dates show as an OFF-WEEK.
4. The schedule stays private until the commissioner clicks Publish Schedule. Leave that to them.

## Past mistakes to avoid

- Don't treat date-specific time requests as more important than the round robin or the splits. They're the lowest priority.
- Check that a typed-out final week really is the mirror of week 1, and ask if it isn't. In Fall 2026 the final week was typed in twice before it matched a true mirror.
- Confirm which team pair the commissioner means before building. Fall 2026 was rebuilt after Team6/Team7 should have been Team5/Team7.
- Don't round-trip times through 12-hour format when writing the CSV.
