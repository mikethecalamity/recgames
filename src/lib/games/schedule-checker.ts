/** Team-by-something grids of game counts, with what's uneven marked. Pure. */
import { clock, mondayOf, weekday } from "./dates";
import type { Game, Setup, Team } from "./season-build";

export interface Cell {
  n: number;
  /** Stands out: too many or too few */
  flag?: "more" | "fewer";
  /** The team's own square in an opponents grid: its total games */
  self?: boolean;
}
export interface Column {
  label: string;
  title?: string;
}
export interface Grid {
  title: string;
  cols: Column[];
  rows: { id: string; name: string; cells: Cell[] }[];
  /** Flagged counts (pairs, in an opponents grid) */
  off: number;
  pairs?: boolean;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** 0 = Monday */
const dayOf = (date: string) => (weekday(date) + 6) % 7;
const shortDate = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
/** More than one away from the share */
const flagFor = (n: number, share: number): Cell => (Math.abs(n - share) > 1 + 1e-9 ? { n, flag: n > share ? "more" : "fewer" } : { n });
const offIn = (rows: Grid["rows"]) => rows.flatMap((r) => r.cells).filter((c) => c.flag).length;

export function scheduleGrids(setup: Setup, games: Game[]): Grid[] {
  const nights = new Map(setup.nights.map((n, at) => [n.dayId, { ...n, at }]));
  const placed = games.map((g) => {
    const night = nights.get(g.night);
    return {
      home: g.home,
      away: g.away,
      night,
      time: night?.slots.find((s) => s.id === g.slot)?.time,
      place: night?.places.find((p) => p.key === g.place)?.key,
    };
  });
  type Placed = (typeof placed)[number];
  const mine = new Map(setup.teams.map((t) => [t.id, placed.filter((g) => g.home === t.id || g.away === t.id)]));
  const row = (t: Team, cells: Cell[]) => ({ id: t.id, name: t.name, cells });

  /**
   * One column per key, or no grid when there'd be only one. A team's even share of a column is its games split the way
   * the whole league's games are, so a time only some nights have, or a week with fewer nights, isn't called uneven.
   */
  const spread = (title: string, cols: (Column & { key: string })[], keyOf: (g: Placed) => string | undefined): Grid[] => {
    const count = (list: Placed[]) => cols.map((c) => list.filter((g) => keyOf(g) === c.key).length);
    const league = count(placed);
    const all = sum(league);
    const unset = placed.some((g) => keyOf(g) === undefined);
    if (cols.length + Number(unset) < 2) return [];
    const rows = setup.teams.map((t) => {
      const own = count(mine.get(t.id)!);
      const total = sum(own);
      const cells = own.map((n, i) => flagFor(n, all ? (total * league[i]) / all : 0));
      return row(t, unset ? [...cells, { n: mine.get(t.id)!.length - total }] : cells);
    });
    return [{ title, cols: unset ? [...cols, { key: "", label: "Not set" }] : cols, rows, off: offIn(rows) }];
  };

  const opponents = (title: string, teams: Team[]): Grid => {
    const met = (a: string, b: string) => mine.get(a)!.filter((g) => g.home === b || g.away === b).length;
    // With divisions, a pair is compared with the others in its division, or with the others between divisions
    const kind = (a: Team, b: Team) => {
      const [x, y] = [setup.divisions?.of.get(a.id), setup.divisions?.of.get(b.id)];
      return x === y ? (x ?? "") : "cross";
    };
    const usual = new Map(
      [
        ...Map.groupBy(
          teams.flatMap((a, i) => teams.slice(i + 1).map((b) => [kind(a, b), met(a.id, b.id)] as const)),
          ([k]) => k,
        ),
      ].map(([k, list]) => {
        const counts = list.map(([, n]) => n).sort((a, b) => a - b);
        const median = (counts[Math.floor((counts.length - 1) / 2)] + counts[Math.floor(counts.length / 2)]) / 2;
        return [k, { min: counts[0], max: counts[counts.length - 1], median }];
      }),
    );
    const rows = teams.map((a) =>
      row(
        a,
        teams.map((b): Cell => {
          if (a === b) return { n: mine.get(a.id)!.length, self: true };
          const n = met(a.id, b.id);
          const { min, max, median } = usual.get(kind(a, b))!;
          if (n > median && n - min >= 2) return { n, flag: "more" };
          if (n < median && max - n >= 2) return { n, flag: "fewer" };
          return { n };
        }),
      ),
    );
    return { title, cols: teams.map((t) => ({ label: t.name, title: t.name })), rows, off: offIn(rows) / 2, pairs: true };
  };

  const places = new Map(setup.nights.flatMap((n) => n.places.map((p) => [p.key, p.label] as const)));
  const venues = [...places].map(([key, label]) => ({ key, label }));
  const times = [...new Set(setup.nights.flatMap((n) => n.slots.map((s) => s.time)))].sort();
  const weeks = [...new Set(setup.nights.map((n) => mondayOf(n.date)))].sort();
  const days = [...new Set(setup.nights.map((n) => dayOf(n.date)))].sort();

  return [
    opponents("Opponents", setup.teams),
    ...spread("Venues", venues, (g) => g.place),
    ...spread(
      "Times",
      times.map((t) => ({ key: t, label: clock(t) })),
      (g) => g.time,
    ),
    // Nothing to see when every team plays the same number every week: it only shows byes and missing or extra games
    ...spread(
      "Weeks",
      weeks.map((w, i) => ({ key: w, label: String(i + 1), title: `Week of ${shortDate(w)}` })),
      (g) => g.night && mondayOf(g.night.date),
    ).filter((grid) => new Set(grid.rows.flatMap((r) => r.cells.map((c) => c.n))).size > 1),
    ...spread(
      "Weekdays",
      days.map((d) => ({ key: String(d), label: WEEKDAYS[d] })),
      (g) => g.night && String(dayOf(g.night.date)),
    ),
  ];
}
