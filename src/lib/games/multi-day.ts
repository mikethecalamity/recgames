/**
 * The schedule search for seasons with more than one game night in a calendar week (Monday and Wednesday, say). The
 * one-night solver treats a night as a week; here a week is several nights, a team may play more than once in it (never
 * twice in a night), and nights may have different times and courts. Pure and seeded, like season-solver.
 *
 * Hard by construction: each week holds its set number of games, and every team plays its even share of them, rounded
 * down or up. Then, ahead of the league's own rules: season totals within one, opponents as even as possible, and no
 * pair a long way ahead of another at any point. All the rules are annealed at once and the best by rule order is kept.
 *
 * The streak rules with two games a week: a week counts as "at 6 PM" (or "on Court 1") only if every game the team
 * played that week was, and streaks are weeks in a row like that. With one game a week that is the old meaning.
 */
import { lexLess } from "./anneal";
import { byeCounts } from "./byes";
import {
  RULES,
  rematchCost,
  rematchGap,
  requestWeights,
  rng,
  type Rule,
  type SolvedGame,
  type SolverInput,
  type SolverResult,
} from "./season-solver";

export interface Calendar {
  /** One per night, in date order; a SolvedGame's `week` is an index into this and its slot and court into that night's */
  nights: { week: number; day: number; times: string[]; courts: string[] }[];
  /** Games in each calendar week */
  games: number[];
  /** With divisions: the most games a team plays in a week; none = one a night */
  most?: number;
}

/** Season moves for every move per rule of the one-night solver's effort levels. */
const MOVES = 40;
const HOT = 5;
const COLD = 0.3;
const STEP = 1.3;

export function solveCalendar(input: SolverInput, movesPerRule: number): SolverResult {
  const { nights, games: perWeek } = input.calendar!;
  const teams = input.teams;
  const n = teams.length;
  const W = perWeek.length;
  const r = rng(input.seed ?? 1);
  const idx = new Map(teams.map((t, i) => [t, i]));
  const team = (t: string) => {
    const i = idx.get(t);
    if (i === undefined) throw new Error(`"${t}" isn't one of the teams.`);
    return i;
  };
  const times = [...new Set(nights.flatMap((x) => x.times))].sort();
  const courts = [...new Set(nights.flatMap((x) => x.courts))];
  const days = [...new Set(nights.map((x) => x.day))];

  // Every time and court of every night is a cell
  const base: number[] = [];
  const cellNight: number[] = [];
  const cellSlot: number[] = [];
  const cellCourt: number[] = [];
  nights.forEach((night, k) => {
    base.push(cellNight.length);
    night.times.forEach((_, s) =>
      night.courts.forEach((_, c) => {
        cellNight.push(k);
        cellSlot.push(s);
        cellCourt.push(c);
      }),
    );
  });
  const size = cellNight.length;
  const cellAt = (night: number, slot: number, court: number) => {
    const x = nights[night];
    if (!x || slot < 0 || slot >= x.times.length || court < 0 || court >= x.courts.length) return -1;
    return base[night] + slot * x.courts.length + court;
  };
  const weekCells = perWeek.map((_, w) => cellNight.flatMap((k, c) => (nights[k].week === w ? [c] : [])));
  const div = input.divisions;
  const crosses = (a: number, b: number) => !!div && div.of[a] !== div.of[b];
  // Divisions of different sizes don't share a week evenly
  const lo = perWeek.map((g) => (div ? 0 : Math.floor((2 * g) / n)));
  const hi = perWeek.map((g, w) => (div ? (input.calendar!.most ?? nights.filter((x) => x.week === w).length) : Math.ceil((2 * g) / n)));

  // A mirrored final week is week 1 with each night's times and courts turned around and home and away swapped
  const mirrorOf = new Int32Array(size).fill(-1);
  if (input.mirrorFinalWeek) {
    const first = nights.flatMap((x, k) => (x.week === 0 ? [k] : []));
    const last = nights.flatMap((x, k) => (x.week === W - 1 ? [k] : []));
    const same = (a: number, b: number) =>
      nights[a].times.length === nights[b].times.length && nights[a].courts.length === nights[b].courts.length;
    if (W < 2 || first.length !== last.length || perWeek[0] !== perWeek[W - 1] || !first.every((k, i) => same(k, last[i])))
      throw new Error("The final week can't repeat week 1: the two weeks don't have the same nights.");
    last.forEach((k, i) => {
      const x = nights[k];
      for (let s = 0; s < x.times.length; s++)
        for (let c = 0; c < x.courts.length; c++)
          mirrorOf[cellAt(k, s, c)] = cellAt(first[i], x.times.length - 1 - s, x.courts.length - 1 - c);
    });
  }

  const H = new Int16Array(size).fill(-1);
  const A = new Int16Array(size).fill(-1);
  const stuck = new Uint8Array(size);
  const copyMirror = () => {
    for (let c = 0; c < size; c++) {
      const from = mirrorOf[c];
      if (from < 0) continue;
      H[c] = A[from];
      A[c] = H[from];
    }
  };

  // Per team: games this week, and the last night it was seen in
  const count = new Int16Array(n);
  const seen = new Int32Array(n);
  let stamp = 0;
  /** A week has its games, nobody twice in a night, and (complete) everyone's share. */
  const fits = (w: number, complete = true): boolean => {
    count.fill(0);
    let night = -1;
    let games = 0;
    for (const c of weekCells[w]) {
      if (cellNight[c] !== night) {
        night = cellNight[c];
        stamp++;
      }
      const h = H[c];
      if (h < 0) continue;
      const a = A[c];
      if (h === a || seen[h] === stamp || seen[a] === stamp) return false;
      seen[h] = seen[a] = stamp;
      games++;
      if (++count[h] > hi[w] || ++count[a] > hi[w]) return false;
    }
    return !complete || (games === perWeek[w] && count.every((x) => x >= lo[w]));
  };

  const locks = (input.locked ?? []).map((g) => {
    let cell = cellAt(g.week, g.slot, g.court);
    if (cell < 0) throw new Error("A locked game uses a night, time or court that isn't on the schedule.");
    let [home, away] = [team(g.home), team(g.away)];
    if (mirrorOf[cell] >= 0) [cell, home, away] = [mirrorOf[cell], away, home];
    return { cell, home, away };
  });
  for (const g of locks) {
    if (stuck[g.cell] && (H[g.cell] !== g.home || A[g.cell] !== g.away)) throw new Error("Two locked games are on one court at one time.");
    H[g.cell] = g.home;
    A[g.cell] = g.away;
    stuck[g.cell] = 1;
  }
  copyMirror();
  if (!perWeek.every((_, w) => fits(w, false)))
    throw new Error("The locked games give a team more games than it can play that night or week. Unlock one.");

  if (input.current) {
    const locked = stuck.slice();
    const before = [H.slice(), A.slice()];
    H.fill(-1);
    A.fill(-1);
    for (const g of input.current) {
      const c = cellAt(g.week, g.slot, g.court);
      if (c < 0 || H[c] >= 0) throw new Error("The schedule to improve has a game outside the nights, times or courts.");
      H[c] = team(g.home);
      A[c] = team(g.away);
    }
    const moved = locked.some((x, c) => x && (H[c] !== before[0][c] || A[c] !== before[1][c]));
    if (moved) throw new Error("A locked game isn't where the schedule to improve has it. Move it there first, or start over.");
    if (input.mirrorFinalWeek && mirrorOf.some((from, c) => from >= 0 && (H[c] !== A[from] || A[c] !== H[from])))
      throw new Error("The schedule to improve has a final week that doesn't mirror week 1.");
    if (!perWeek.every((_, w) => fits(w))) throw new Error("The schedule to improve doesn't give every team its games each week.");
  } else {
    // Fill week by week: the emptiest night, the teams furthest behind, pairs that have met least
    const met = new Int16Array(n * n);
    const total = new Int16Array(n);
    const open = [H.slice(), A.slice()];
    const fill = (): boolean => {
      H.set(open[0]);
      A.set(open[1]);
      met.fill(0);
      total.fill(0);
      const add = (h: number, a: number) => {
        met[h * n + a]++;
        met[a * n + h]++;
        total[h]++;
        total[a]++;
      };
      for (let w = 0; w < W; w++) {
        if (input.mirrorFinalWeek && w === W - 1) break;
        const week = new Int16Array(n);
        const on = new Map<number, Set<number>>();
        let have = 0;
        for (const c of weekCells[w]) {
          const set = on.get(cellNight[c]) ?? new Set<number>();
          on.set(cellNight[c], set);
          if (H[c] < 0) continue;
          for (const t of [H[c], A[c]]) {
            week[t]++;
            set.add(t);
          }
          add(H[c], A[c]);
          have++;
        }
        for (; have < perWeek[w]; have++) {
          let pick: { c: number; h: number; a: number; cost: number } | null = null;
          for (const c of weekCells[w]) {
            if (H[c] >= 0) continue;
            const busy = on.get(cellNight[c])!;
            const crowd = busy.size * 1e9 + r.next() * 1e6;
            if (pick && crowd > pick.cost + 1e9) continue;
            for (let h = 0; h < n; h++) {
              if (busy.has(h) || week[h] >= hi[w]) continue;
              for (let a = h + 1; a < n; a++) {
                if (busy.has(a) || week[a] >= hi[w]) continue;
                const cost = crowd + (week[h] + week[a]) * 1e8 + met[h * n + a] * 1e7 + (total[h] + total[a]) * 1e5 + r.next() * 1e4;
                if (!pick || cost < pick.cost) pick = { c, h, a, cost };
              }
            }
          }
          if (!pick) return false;
          const { c, h, a } = pick;
          const flip = r.next() < 0.5;
          H[c] = flip ? a : h;
          A[c] = flip ? h : a;
          on.get(cellNight[c])!.add(h).add(a);
          week[h]++;
          week[a]++;
          add(h, a);
        }
      }
      copyMirror();
      return perWeek.every((_, w) => fits(w));
    };
    let tries = 0;
    while (!fill()) if (++tries === 200) throw new Error("Couldn't fit the games around the locked ones. Unlock some and try again.");
  }

  // ---- Scoring ----
  const rules: readonly Rule[] = input.rules ?? RULES;
  const at = Object.fromEntries(RULES.map((rule, i) => [rule, i + 3])) as Record<Rule, number>;
  const K = RULES.length + 3; // season totals, opponents, order, then every rule
  const requests = input.requests ?? [];
  const weigh = (group: typeof requests, units: number) => {
    const of = requestWeights(group, units);
    const top = Math.max(1, ...of.values());
    return group.map((q) => ({ ...q, t: team(q.team), weight: of.get(q.priority ?? 1)!, top }));
  };
  const dated = weigh(
    requests.filter((q) => q.week !== undefined),
    1,
  );
  const season = weigh(
    requests.filter((q) => q.week === undefined),
    nights.length,
  );
  const apart: number[][] = teams.map(() => []);
  for (const [a, b] of input.keepApart ?? []) {
    apart[team(a)].push(team(b));
    apart[team(b)].push(team(a));
  }
  const share = (of: (c: number) => number, len: number) => {
    const out = new Array<number>(len).fill(0);
    for (let c = 0; c < size; c++) out[of(c)] += 1 / size;
    return out;
  };
  const timeOf = cellNight.map((k, c) => times.indexOf(nights[k].times[cellSlot[c]]));
  const courtOf = cellNight.map((k, c) => courts.indexOf(nights[k].courts[cellCourt[c]]));
  const dayOf = cellNight.map((k) => days.indexOf(nights[k].day));
  const dims = [
    { rule: at.day_split, of: dayOf, share: share((c) => dayOf[c], days.length) },
    { rule: at.time_split, of: timeOf, share: share((c) => timeOf[c], times.length) },
    { rule: at.court_split, of: courtOf, share: share((c) => courtOf[c], courts.length) },
  ].map((d) => ({ ...d, n: new Int16Array(n * d.share.length) }));

  const played = new Int16Array(n);
  const home = new Int16Array(n);
  const met = new Int16Array(n * n);
  const lastMet = new Int16Array(n * n);
  const gap = rematchGap((n * (n - 1)) / 2 / Math.max(...perWeek)); // from the weeks a round robin takes
  // Per pair: a division's own round robin is shorter than everyone's
  const sizes = new Map<number, number>();
  for (const d of div?.of ?? []) sizes.set(d, (sizes.get(d) ?? 0) + 1);
  const gapOf = (a: number, b: number) => {
    if (!div || crosses(a, b)) return gap;
    const size = sizes.get(div.of[a])!;
    return rematchGap(size - 1 + (size % 2));
  };
  const gaps = new Int16Array(n * n);
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) gaps[a * n + b] = gapOf(a, b);
  const ownPairs = [...sizes.values()].reduce((x, s) => x + (s * (s - 1)) / 2, 0);
  // Two divisions with an odd number of teams: the ones sitting out may play each other, where there's room for that
  const spare = nights.map((x) => {
    const full = [...sizes.values()].reduce((s, v) => s + Math.floor(v / 2), 0);
    const odd = [...sizes.values()].filter((s) => s % 2).length;
    return Math.max(0, Math.min(Math.floor(odd / 2), x.times.length * x.courts.length - full));
  });
  const crossed = new Int16Array(nights.length); // games between divisions, by night
  const atTime = new Int16Array(n); // this week's one time, or -2 for more than one
  const onCourt = new Int16Array(n);
  const onDay = new Int16Array(n);
  const run = new Int16Array(n * 6); // the last two weeks' times, then courts, then days
  const byeBits = new Float64Array(n);
  const memo = new Map<number, ReturnType<typeof byeCounts>>();
  const night = new Int32Array(n * times.length).fill(-1); // the night a team last played at a time
  const P = (n * (n - 1)) / 2;
  const G = perWeek.reduce((a, b) => a + b, 0);
  const evenest = (G % P) * (Math.floor(G / P) + 1) ** 2 + (P - (G % P)) * Math.floor(G / P) ** 2;
  const most = Math.ceil((2 * G) / n);
  const least = Math.floor((2 * G) / n);
  const atCount = new Int32Array(G + 2); // pairs that have met k times

  const score = (out: Float64Array) => {
    out.fill(0);
    for (const x of [played, home, met, byeBits, atCount, ...dims.map((d) => d.n)]) x.fill(0);
    lastMet.fill(-W - gap);
    run.fill(-1);
    night.fill(-1);
    atCount[0] = P;
    crossed.fill(0);
    let ownMet = 0;
    let done = -1; // the night every division has played itself by
    let low = 0;
    let high = 0;
    let c = 0;
    for (let w = 0; w < W; w++) {
      count.fill(0);
      for (const end = c + weekCells[w].length; c < end; c++) {
        const h = H[c];
        if (h < 0) continue;
        const a = A[c];
        const key = h < a ? h * n + a : a * n + h;
        const k = met[key]++;
        atCount[k]--;
        atCount[k + 1]++;
        if (div) {
          if (crosses(h, a)) crossed[cellNight[c]]++;
          else if (!k && ++ownMet === ownPairs) done = cellNight[c];
        }
        while (atCount[low] === 0) low++;
        if (k + 1 > high) high = k + 1;
        if (high - low > 1 && !div) out[2]++;
        out[at.no_rematch_b2b] += rematchCost(gaps[key], w - lastMet[key]);
        lastMet[key] = w;
        home[h]++;
        const time = timeOf[c];
        for (let side = 0; side < 2; side++) {
          const t = side ? a : h;
          const first = count[t]++ === 0;
          atTime[t] = first || atTime[t] === time ? time : -2;
          onCourt[t] = first || onCourt[t] === courtOf[c] ? courtOf[c] : -2;
          onDay[t] = first || onDay[t] === dayOf[c] ? dayOf[c] : -2;
          played[t]++;
          for (const d of dims) d.n[t * d.share.length + d.of[c]]++;
          const vs = side ? h : a;
          // Counted once, when the second of the pair turns up at this night and time
          for (const u of apart[t]) if (u !== vs && night[u * times.length + time] === cellNight[c]) out[at.keep_apart]++;
          night[t * times.length + time] = cellNight[c];
        }
      }
      for (let t = 0; t < n; t++) {
        if (!count[t]) {
          byeBits[t] += 2 ** w;
          continue;
        }
        for (const [now, i, streak, b2b] of [
          [atTime[t], t * 6, at.time_streaks, at.time_b2b],
          [onCourt[t], t * 6 + 2, at.court_streaks, at.court_b2b],
          [onDay[t], t * 6 + 4, at.day_streaks, at.day_b2b],
        ]) {
          if (now >= 0 && now === run[i]) {
            out[b2b]++;
            if (now === run[i + 1]) out[streak]++;
          }
          run[i + 1] = run[i];
          run[i] = now;
        }
      }
    }
    for (let i = 0; i < n * n; i++) out[1] += met[i] * met[i];
    if (!div) out[1] -= evenest;
    else {
      // First of all, no game between divisions before its time
      out[2] = out[1];
      out[1] = 0;
      for (let k = 0; k < nights.length; k++)
        if (!div.first || done < 0 || k < done) out[0] += Math.max(0, crossed[k] - (div.first ? spare[k] : 0));
      // Then each pair as often as asked
      if (div.meetings)
        for (let a = 0; a < n; a++)
          for (let b = a + 1; b < n; b++) if (div.first || !crosses(a, b)) out[0] += Math.abs(met[b * n + a] - div.meetings);
    }
    // bye_balance is the season totals, counted first
    for (let t = 0; t < n; t++) {
      // Pairs meeting as often as asked settle it: a bigger division plays more
      if (!div?.meetings) out[div ? 1 : 0] += Math.max(0, played[t] - most, least - played[t]);
      out[at.home_away] += Math.max(0, Math.max(home[t], played[t] - home[t]) - Math.ceil(played[t] / 2));
      for (const d of dims) {
        const len = d.share.length;
        for (let i = 0; i < len; i++) out[d.rule] += Math.max(0, d.n[t * len + i] - Math.ceil(played[t] * d.share[i] - 1e-9));
      }
      const bits = byeBits[t];
      if (!bits) continue;
      let b = memo.get(bits);
      if (!b) {
        const sat = [...Array(W).keys()].filter((w) => Math.floor(bits / 2 ** w) % 2);
        memo.set(bits, (b = byeCounts(W, [sat])));
      }
      out[at.bye_b2b] += b.bye_b2b;
      out[at.bye_halves] += b.bye_halves;
      out[at.bye_spacing] += b.bye_spacing;
    }
    // Requests are for one night: sit it out, or play at its first or last time
    const missed = (t: number, k: number, kind: string) => {
      for (let i = base[k]; i < size && cellNight[i] === k; i++) {
        if (H[i] !== t && A[i] !== t) continue;
        return kind === "bye" || cellSlot[i] !== (kind === "early" ? 0 : nights[k].times.length - 1);
      }
      return false;
    };
    for (const q of dated) if (missed(q.t, q.week!, q.kind)) out[at[q.kind === "bye" ? "bye_requests" : "dated_requests"]] += q.weight;
    for (const q of season) for (let k = 0; k < nights.length; k++) if (missed(q.t, k, q.kind)) out[at.season_requests] += q.weight;
  };

  // ---- Moves: each changes some cells, and is kept only if the weeks still fit and the score allows ----
  const log: number[] = [];
  const set = (c: number, h: number, a: number) => {
    if (stuck[c] || mirrorOf[c] >= 0) return false;
    log.push(c, H[c], A[c]);
    H[c] = h;
    A[c] = a;
    return true;
  };
  const swapCells = (x: number, y: number) => {
    const [h, a] = [H[x], A[x]];
    return set(x, H[y], A[y]) && set(y, h, a);
  };
  const playing = (w: number, t: number) => weekCells[w].filter((c) => H[c] === t || A[c] === t);
  const trade = (c: number, x: number, y: number) => set(c, H[c] === x ? y : H[c], A[c] === x ? y : A[c]);
  /** Moves that keep a division's round robin: two of its weeks trade, or two of its teams trade the whole season. */
  const divisionMove = (): boolean => {
    const d = div!.of[r.int(n)];
    if (r.next() < 0.5) {
      const mates = div!.of.flatMap((x, t) => (x === d ? [t] : []));
      const [t, u] = [mates[r.int(mates.length)], mates[r.int(mates.length)]];
      if (t === u) return false;
      for (let c = 0; c < size; c++) {
        const [h, a] = [H[c], A[c]];
        if (h !== t && a !== t && h !== u && a !== u) continue;
        if (!set(c, h === t ? u : h === u ? t : h, a === t ? u : a === u ? t : a)) return false;
      }
      return log.length > 0;
    }
    // Whole nights, or only this division's games on them
    const [x, y] = [r.int(nights.length), r.int(nights.length)];
    if (x === y) return false;
    const all = r.next() < 0.5;
    const games = (k: number) => {
      const out: number[] = [];
      for (let c = base[k]; c < size && cellNight[c] === k; c++)
        if (H[c] >= 0 && (all || (div!.of[H[c]] === d && div!.of[A[c]] === d))) out.push(c);
      return out;
    };
    const [p, q] = [games(x), games(y)];
    return p.length > 0 && p.length === q.length && p.every((c, i) => swapCells(c, q[i]));
  };
  const move = (): boolean => {
    if (div && r.next() < 0.3) return divisionMove();
    const roll = r.next();
    const x = r.int(size);
    const wx = nights[cellNight[x]].week;
    if (roll < 0.35) {
      // Another time, court or night of the same week
      const y = weekCells[wx][r.int(weekCells[wx].length)];
      return x !== y && (H[x] >= 0 || H[y] >= 0) && swapCells(x, y);
    }
    if (H[x] < 0) return false;
    if (roll < 0.55) {
      const y = r.int(size);
      return H[y] >= 0 && x !== y && swapCells(x, y);
    }
    if (roll < 0.62) return set(x, A[x], H[x]);
    const t = r.next() < 0.5 ? H[x] : A[x];
    const u = r.int(n);
    if (t === u) return false;
    if (roll < 0.9) {
      // Another team takes this one's place, trading with one of its own games or just stepping in
      const theirs = r.next() < 0.75 ? r.int(size) : -1;
      if (theirs < 0) return trade(x, t, u);
      const other = H[theirs] === u || A[theirs] === u ? theirs : playing(wx, u)[0];
      return other !== undefined && other !== x && trade(x, t, u) && trade(other, u, t);
    }
    // Two teams trade everything over a run of weeks
    const from = r.int(W);
    const to = from + r.int(W - from);
    for (let w = from; w <= to; w++)
      for (const c of weekCells[w]) {
        const [h, a] = [H[c], A[c]];
        if (h !== t && a !== t && h !== u && a !== u) continue;
        if (mirrorOf[c] >= 0) continue;
        if (!set(c, h === t ? u : h === u ? t : h, a === t ? u : a === u ? t : a)) return false;
      }
    return log.length > 0;
  };
  const undo = () => {
    for (let i = log.length - 3; i >= 0; i -= 3) {
      H[log[i]] = log[i + 1];
      A[log[i]] = log[i + 2];
    }
    copyMirror();
  };

  // The first of the back-to-back rules: one for each split, then home and away
  const pivot = rules.length - 1 - rules.filter((r) => r.endsWith("_split")).length;
  const weight = new Float64Array(K);
  rules.forEach((rule, i) => {
    const scale = rule === "season_requests" ? (season[0]?.top ?? 1) : /^(dated|bye)_requests$/.test(rule) ? (dated[0]?.top ?? 1) : 1;
    weight[at[rule]] = Math.max(0.5, STEP ** (pivot - i)) / scale;
  });
  const heavy = STEP ** pivot;
  weight.set([heavy * 8, heavy * 2, heavy], 0);
  const rank = [0, 1, 2, ...rules.map((rule) => at[rule])];
  const sum = (v: Float64Array) => v.reduce((s, x, i) => s + x * weight[i], 0);
  const vector = (v: Float64Array) => rank.map((i) => v[i]);

  const cur = new Float64Array(K);
  const next = new Float64Array(K);
  score(cur);
  let curSum = sum(cur);
  let best = vector(cur);
  let saved = [H.slice(), A.slice()];
  const moves = movesPerRule * MOVES;
  const polish = Math.round(moves * 0.85);
  for (let it = 0; it < moves && best.some((x) => x > 0); it++) {
    if (it === polish) {
      H.set(saved[0]);
      A.set(saved[1]);
      score(cur);
    }
    log.length = 0;
    if (!move()) {
      undo();
      continue;
    }
    copyMirror();
    let ok = true;
    let checked = -1;
    for (let i = 0; i < log.length && ok; i += 3) {
      const w = nights[cellNight[log[i]]].week;
      if (w === checked) continue;
      checked = w;
      ok = fits(w) && (!input.mirrorFinalWeek || w !== 0 || fits(W - 1));
    }
    if (ok) {
      score(next);
      const s = sum(next);
      const temp = HOT * (COLD / HOT) ** (it / moves);
      ok = it >= polish ? !lexLess(vector(cur), vector(next)) : s <= curSum || r.next() < Math.exp((curSum - s) / temp);
      if (ok) {
        curSum = s;
        cur.set(next);
        const v = vector(next);
        if (lexLess(v, best)) {
          best = v;
          saved = [H.slice(), A.slice()];
        }
      }
    }
    if (!ok) undo();
  }

  const games: SolvedGame[] = [];
  const [h, a] = saved;
  for (let c = 0; c < size; c++)
    if (h[c] >= 0) games.push({ week: cellNight[c], slot: cellSlot[c], court: cellCourt[c], home: teams[h[c]], away: teams[a[c]] });
  return {
    games,
    byes: [],
    first: best.slice(0, 3),
    scores: rules.map((rule, i) => ({ rule, value: best[i + 3] })),
    firstWeekLayout: null,
    proven: false,
  };
}
