import type { Laid, Problem, Rng } from "./season-solver";

/**
 * The exact best schedule for the season BVLA plays: 8 teams, 2 times × 2 courts, 10 to 14 weeks (an even number).
 *
 * One round of 7 weeks is small enough to list in full: every way to play it with nobody at the same time, or on the same
 * court, 3 weeks running. The weeks after it are listed the same way, backwards from the last week. A season is one of
 * each that fit: every team's early games and first-court games add up to exactly half, nothing runs on over the join,
 * and rematches are far enough apart. The fitting half is looked up, not searched for, so all of them get compared.
 *
 * With the first and last weeks locked, what it returns is proven best. Otherwise those two weeks are drawn at random
 * and the rest is best for them.
 * With weeks already played, many last weeks are drawn and the best season among them wins.
 */

const TEAMS = 8;
const ROUND = 7;
const ALL = 255;
const HALF_KEY = 2 ** 24;
/** Halves kept per try: far more than a season with locked weeks has (about 70,000) */
const MOST = 600_000;

/** Few enough ways to play the first round to try many last weeks against them */
const FEW = 20_000;

/** A week's times: who plays whom, and which 4 teams play early (bit per team) */
interface Week {
  /** Bit per pair of teams */
  pairs: number;
  early: number;
  /** The four ways to use the courts: the teams on the first one (bit per team) */
  courts: number[];
}
/** A half laid out from its outer week to the join */
interface Half {
  weeks: Week[];
  courts: number[];
  timeRepeats: number;
  courtRepeats: number;
  /** The same by team, as `counted` packs them */
  timeEach: number;
  courtEach: number;
  /** Teams at the same time (on the same court) in the two weeks nearest the join */
  timeStay: number;
  courtStay: number;
}

const bitsIn = Uint8Array.from({ length: 256 }, (_, m) => [...m.toString(2)].filter((b) => b === "1").length);
/** Counts per team, 3 bits each, so a half's totals add up in one number */
const counted = Array.from({ length: 256 }, (_, m) => {
  let k = 0;
  for (let t = 0; t < TEAMS; t++) if ((m >> t) & 1) k |= 1 << (3 * t);
  return k;
});
const pairBit = (() => {
  const at = Array.from({ length: TEAMS }, () => new Array<number>(TEAMS).fill(0));
  let i = 0;
  for (let a = 0; a < TEAMS; a++) for (let b = a + 1; b < TEAMS; b++) at[a][b] = at[b][a] = 1 << i++;
  return at;
})();

let known: Week[] | null = null;
/** The early games per team a half may end up with, to give up early on the rest */
interface Wanted {
  times: Set<number>;
  canReach: (key: number, weeksLeft: number) => boolean;
}
function wantedOf(times: Set<number>): Wanted {
  const low = new Array<number>(TEAMS).fill(7);
  const high = new Array<number>(TEAMS).fill(0);
  for (const key of times)
    for (let t = 0; t < TEAMS; t++) {
      const k = (key >> (3 * t)) & 7;
      low[t] = Math.min(low[t], k);
      high[t] = Math.max(high[t], k);
    }
  const canReach = (key: number, weeksLeft: number) => {
    for (let t = 0; t < TEAMS; t++) {
      const k = (key >> (3 * t)) & 7;
      if (k > high[t] || k + weeksLeft < low[t]) return false;
    }
    return true;
  };
  return { times, canReach };
}

/** Every way to play one week: 105 sets of matchups × 6 choices of the early games. */
function allWeeks(): Week[] {
  if (known) return known;
  const out: Week[] = [];
  const pairUp = (left: number[], games: [number, number][]) => {
    if (left.length) {
      const [first, ...rest] = left;
      for (const o of rest)
        pairUp(
          rest.filter((t) => t !== o),
          [...games, [first, o]],
        );
      return;
    }
    const pairs = games.reduce((m, [a, b]) => m | pairBit[a][b], 0);
    const g = games.map(([a, b]) => (1 << a) | (1 << b));
    for (let i = 0; i < 4; i++)
      for (let j = i + 1; j < 4; j++) {
        const [k, l] = [0, 1, 2, 3].filter((x) => x !== i && x !== j);
        out.push({ pairs, early: g[i] | g[j], courts: [g[i] | g[k], g[i] | g[l], g[j] | g[k], g[j] | g[l]] });
      }
  };
  pairUp([0, 1, 2, 3, 4, 5, 6, 7], []);
  return (known = out);
}

export const twoHalvesFit = (p: Problem) =>
  p.n === TEAMS &&
  p.slots === 2 &&
  p.courts === 2 &&
  p.weeks % 2 === 0 &&
  p.weeks > ROUND + 2 &&
  p.weeks <= 2 * ROUND &&
  !p.mirror &&
  !p.layouts.length &&
  !p.dated.length &&
  !p.season.length;

/** One number to compare by: `worst`, then the first-ranked rule's sum of squares, then the other's (each under 1e4) */
const unevenKey = (worst: number, time: number, court: number, timeFirst: boolean) =>
  worst * 1e8 + (timeFirst ? time * 1e4 + court : court * 1e4 + time);

/**
 * How unevenly a season's repeats fall on the teams. First the most any one team has, times and courts together; then each
 * rule's own spread (2, 4 and 6 is worse than 4, 4 and 4), the rule ranked first counting first.
 */
export function unevenRepeats(L: Laid, n: number, weeks: number, timeFirst: boolean): number {
  let [worst, time, court] = [0, 0, 0];
  for (let t = 0; t < n; t++) {
    let [a, b] = [0, 0];
    for (let i = n + t; i < weeks * n; i += n) {
      if (L.slot[i] === L.slot[i - n]) a++;
      if (L.court[i] === L.court[i - n]) b++;
    }
    worst = Math.max(worst, a + b);
    time += a * a;
    court += b * b;
  }
  return unevenKey(worst, time, court, timeFirst);
}

/**
 * The best season there is with every rule met but the repeats; L is null when there's none. Only for a season
 * twoHalvesFit takes. `lastWeeks`: how many to draw when weeks are already played (one in 60 or so fits). Unless it's proven, another draw (the same `r` again) may do better.
 */
export function solveTwoHalves(p: Problem, r: Rng, lastWeeks: number): { L: Laid | null; proven: boolean; draws: number } {
  const { n, weeks: W, gap } = p;
  // What each week can be: its locked games as they are, and kept-apart teams at different times unless they meet
  const options = Array.from({ length: W }, (_, w) => {
    const from = w < ROUND ? 0 : ROUND;
    const to = w < ROUND ? ROUND : W;
    const here = p.locks.filter((g) => g.week === w);
    const elsewhere = p.locks.reduce((m, g) => (g.week !== w && g.week >= from && g.week < to ? m | pairBit[g.home][g.away] : m), 0);
    return allWeeks().flatMap((o): Week[] => {
      if (o.pairs & elsewhere) return [];
      for (const [a, b] of p.apart) if (!(((o.early >> a) ^ (o.early >> b)) & 1) && !(o.pairs & pairBit[a][b])) return [];
      for (const g of here) if (!(o.pairs & pairBit[g.home][g.away]) || ((o.early >> g.home) & 1) !== (g.cell < 2 ? 1 : 0)) return [];
      if (!here.length) return [o];
      const courts = o.courts.filter((c) => here.every((g) => ((c >> g.home) & 1) === (g.cell % 2 ? 0 : 1)));
      return courts.length ? [{ ...o, courts }] : [];
    });
  });

  let proven = true;
  /** Lists the halves of `weeks` (outer week first); false when there were too many to list them all */
  const list = (weeks: number[], each: (key: number, half: Half) => void, wanted?: Wanted) => {
    let outer = options[weeks[0]].flatMap((o) => o.courts.map((c) => [o, c] as const));
    if (outer.length > 1) {
      proven = false;
      outer = [outer[r.int(outer.length)]];
    }
    const path: Week[] = [];
    const courts: number[] = [];
    let found = 0;
    // A round's weeks without locks share one list of options, which shrinks as pairs get used
    const place = (
      at: number,
      last: number,
      stay: number,
      repeats: number,
      repeated: number,
      key: number,
      time: Omit<Half, "courts" | "courtRepeats" | "courtEach" | "courtStay">,
      timeKey: number,
    ) => {
      if (found >= MOST) return;
      if (at === weeks.length) {
        found++;
        each(timeKey * HALF_KEY + key, { ...time, courts: courts.slice(), courtRepeats: repeats, courtEach: repeated, courtStay: stay });
        return;
      }
      for (const c of time.weeks[at].courts) {
        const same = ~(c ^ last) & ALL;
        if (same & stay) continue;
        courts[at] = c;
        place(at + 1, c, same, repeats + bitsIn[same], repeated + counted[same], key + counted[c], time, timeKey);
      }
    };
    const times = (at: number, used: number, last: number, stay: number, repeats: number, repeated: number, key: number, free: Week[]) => {
      if (found >= MOST) return;
      if (wanted && !wanted.canReach(key, weeks.length - at)) return;
      if (at === weeks.length) {
        if (wanted && !wanted.times.has(key)) return;
        const c = courts[0];
        place(1, c, 0, 0, 0, counted[c], { weeks: path.slice(), timeRepeats: repeats, timeEach: repeated, timeStay: stay }, key);
        return;
      }
      const left = free.filter((o) => !(o.pairs & used));
      const mine = options[weeks[at]] === open ? left : options[weeks[at]];
      for (const o of mine) {
        if (o.pairs & used) continue;
        const same = ~(o.early ^ last) & ALL;
        if (same & stay) continue;
        path[at] = o;
        times(at + 1, used | o.pairs, o.early, same, repeats + bitsIn[same], repeated + counted[same], key + counted[o.early], left);
      }
    };
    // Weeks with nothing locked have the same options: point them at one list
    const plain = weeks.filter((w) => !p.locks.some((g) => g.week === w));
    const open = plain.length ? options[plain[0]] : [];
    for (const w of plain) options[w] = open;
    if (!outer.length) return;
    const [first, court] = outer[0];
    path[0] = first;
    courts[0] = court;
    times(1, first.pairs, first.early, 0, 0, 0, counted[first.early], open);
    if (found >= MOST) proven = false;
  };

  const timeFirst = p.rules.indexOf("time_b2b") < p.rules.indexOf("court_b2b");
  // The round is listed once and kept; the weeks after it are looked up in it as they're listed
  const round = new Map<number, Half[]>();
  let ways = 0;
  list(
    Array.from({ length: ROUND }, (_, w) => w),
    (key, half) => {
      ways++;
      const same = round.get(key);
      if (same) same.push(half);
      else round.set(key, [half]);
    },
  );
  // Fewest repeats first, so a look through them can stop early
  const main = timeFirst ? "timeRepeats" : "courtRepeats";
  for (const halves of round.values()) halves.sort((x, y) => x[main] - y[main]);
  if (!round.size) return { L: null, proven, draws: 1 };

  // Every team plays half its games early and half on the first court
  let each = 0;
  for (let t = 0; t < TEAMS; t++) each += (W / 2) * 8 ** t;
  const whole = each * HALF_KEY + each;
  const farApart = (a: Half, b: Half) => {
    for (let i = 1; i < gap; i++)
      for (let j = 0; i + j <= gap - 1; j++) {
        const x = a.weeks[ROUND - i];
        const y = b.weeks[W - ROUND - 1 - j];
        if (x && y && x.pairs & y.pairs) return false;
      }
    return true;
  };
  /** The two halves as one season, home teams aside */
  const join = (a: Half, b: Half): Laid => {
    const L: Laid = { slot: new Int16Array(W * n), court: new Int16Array(W * n), home: new Int8Array(W * n), opp: new Int16Array(W * n) };
    for (let w = 0; w < W; w++) {
      const [half, i] = w < ROUND ? [a, w] : [b, W - 1 - w];
      for (let t = 0; t < n; t++) {
        L.slot[w * n + t] = (half.weeks[i].early >> t) & 1 ? 0 : 1;
        L.court[w * n + t] = (half.courts[i] >> t) & 1 ? 0 : 1;
        L.opp[w * n + t] = pairBit[t].findIndex((bit) => bit & half.weeks[i].pairs);
      }
    }
    return L;
  };
  let best: [Half, Half] | null = null;
  let lowest = Infinity;
  let evenest = Infinity;
  let ties = 0;
  const after = Array.from({ length: W - ROUND }, (_, i) => W - 1 - i);
  // Weeks already played leave few ways to finish the round, and most last weeks fit none of them: draw more
  const draws = options[W - 1].length > 1 && ways < FEW ? lastWeeks : 1;
  const wanted = wantedOf(new Set([...round.keys()].map((key) => each - Math.floor(key / HALF_KEY))));
  for (let d = 0; d < draws; d++) {
    const look = (key: number, b: Half) => {
      const fits = round.get(whole - key);
      if (!fits) return;
      for (const a of fits) {
        if ((a[main] + b[main]) * 1000 > lowest) break;
        const time = ~(a.weeks[ROUND - 1].early ^ b.weeks[W - ROUND - 1].early) & ALL;
        if (time & (a.timeStay | b.timeStay)) continue;
        const court = ~(a.courts[ROUND - 1] ^ b.courts[W - ROUND - 1]) & ALL;
        if (court & (a.courtStay | b.courtStay)) continue;
        const t = a.timeRepeats + b.timeRepeats + bitsIn[time];
        const c = a.courtRepeats + b.courtRepeats + bitsIn[court];
        const cost = timeFirst ? t * 1000 + c : c * 1000 + t;
        if (cost > lowest || !farApart(a, b)) continue;
        // As unevenRepeats, from the halves: there can be a great many ties
        let [worst, time2, court2] = [0, 0, 0];
        for (let x = 0; x < TEAMS; x++) {
          const at = 3 * x;
          const times = ((a.timeEach >> at) & 7) + ((b.timeEach >> at) & 7) + ((time >> x) & 1);
          const courts = ((a.courtEach >> at) & 7) + ((b.courtEach >> at) & 7) + ((court >> x) & 1);
          worst = Math.max(worst, times + courts);
          time2 += times * times;
          court2 += courts * courts;
        }
        const uneven = unevenKey(worst, time2, court2, timeFirst);
        if (cost === lowest && uneven > evenest) continue;
        if (cost < lowest || uneven < evenest) ties = 0;
        lowest = cost;
        evenest = uneven;
        // Any of the equally good ones, so another seed gives another schedule
        if (r.int(++ties) === 0) best = [a, b];
      }
    };
    list(after, look, draws > 1 ? wanted : undefined);
  }
  if (!best) return { L: null, proven, draws };

  const L = join(...(best as [Half, Half]));
  setHomes(p, L);
  return { L, proven, draws };
}

/** Home teams, as even as the locked games allow: a team with too many hands one over, along a chain of games, to one with too few. */
function setHomes(p: Problem, L: Laid) {
  const { n, weeks: W } = p;
  const stuck = new Uint8Array(W * n);
  const homes = new Array<number>(n).fill(0);
  for (let i = 0; i < W * n; i++) L.home[i] = i % n < L.opp[i] === i < ROUND * n ? 1 : 0;
  for (const g of p.locks) {
    const [h, a] = [g.week * n + g.home, g.week * n + g.away];
    stuck[h] = stuck[a] = 1;
    L.home[h] = 1;
    L.home[a] = 0;
  }
  for (let i = 0; i < W * n; i++) homes[i % n] += L.home[i];
  for (let from = 0; from < n; from++)
    while (homes[from] > W / 2) {
      // Breadth first over games each team is home in, to any team that's short
      const via = new Map<number, number>([[from, -1]]);
      const queue = [from];
      let end = -1;
      for (let q = 0; q < queue.length && end < 0; q++)
        for (let w = 0; w < W; w++) {
          const i = w * n + queue[q];
          if (!L.home[i] || stuck[i] || via.has(L.opp[i])) continue;
          via.set(L.opp[i], i);
          queue.push(L.opp[i]);
          if (homes[L.opp[i]] < W / 2) {
            end = L.opp[i];
            break;
          }
        }
      if (end < 0) break;
      homes[from]--;
      homes[end]++;
      for (let t = end; t !== from; ) {
        const i = via.get(t)!;
        L.home[i] = 0;
        L.home[i - (i % n) + t] = 1;
        t = i % n;
      }
    }
}
