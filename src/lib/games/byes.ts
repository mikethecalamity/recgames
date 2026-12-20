/**
 * Bye rules, for leagues where some teams sit out each week: an odd team count, or more teams than the courts and
 * times hold (10 teams on 2 courts × 2 times: 8 play, 2 sit out). Pure.
 *
 * Without a team's own request, byes should be:
 *   bye_balance  shared evenly: no team sits out more than one more week than any other,
 *   bye_b2b      never in back-to-back weeks (unless the league is so small it can't be helped),
 *   bye_halves   spread over the season: with two byes, one in each half; with three, one in each third…
 *   bye_spacing  as far apart as possible.
 * A team's own bye request ranks above the spreading rules.
 */

export interface ByeCounts {
  bye_balance: number;
  bye_b2b: number;
  bye_halves: number;
  bye_spacing: number;
}

/**
 * Counts for each rule (0 = met) from each team's bye weeks (0-based, any order).
 * bye_spacing adds up, for each gap between a team's byes, the square of how far it falls short of the even spacing
 * (weeks / byes), so one very short gap counts more than two slightly short ones.
 */
export function byeCounts(weeks: number, byeWeeks: number[][]): ByeCounts {
  const out: ByeCounts = { bye_balance: 0, bye_b2b: 0, bye_halves: 0, bye_spacing: 0 };
  const teams = byeWeeks.length;
  if (!teams) return out;
  const total = byeWeeks.reduce((n, b) => n + b.length, 0);
  const cap = Math.ceil(total / teams);
  for (const raw of byeWeeks) {
    const b = [...raw].sort((x, y) => x - y);
    const k = b.length;
    if (k > cap) out.bye_balance += k - cap;
    if (!k) continue;
    const ideal = weeks / k;
    for (let i = 0; i < k; i++) {
      // The i-th bye belongs in the i-th part of the season
      const from = Math.floor(i * ideal);
      const to = Math.floor((i + 1) * ideal);
      if (b[i] < from || b[i] >= to) out.bye_halves++;
      if (i > 0) {
        const gap = b[i] - b[i - 1];
        if (gap === 1) out.bye_b2b++;
        const short = Math.floor(ideal) - gap;
        if (short > 0) out.bye_spacing += short * short;
      }
    }
  }
  return out;
}

/** Each team's bye weeks, from per-week lists of the teams sitting out. */
export function byeWeeksByTeam(teams: string[], byes: { week: number; team: string }[]): number[][] {
  const at = new Map(teams.map((t, i) => [t, i]));
  const out: number[][] = teams.map(() => []);
  for (const b of byes) {
    const i = at.get(b.team);
    if (i !== undefined) out[i].push(b.week);
  }
  return out;
}
