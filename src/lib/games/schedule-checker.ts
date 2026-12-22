/** Team-by-something grids of game counts, with what's uneven marked. Pure. */
import { addDays, weekday } from "./dates";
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
const mondayOf = (date: string) => addDays(date, -dayOf(date));
const shortDate = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const clock = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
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
    const counts = teams.flatMap((a, i) => teams.slice(i + 1).map((b) => met(a.id, b.id))).sort((a, b) => a - b);
    const min = counts[0];
    const max = counts[counts.length - 1];
    const median = (counts[Math.floor((counts.length - 1) / 2)] + counts[Math.floor(counts.length / 2)]) / 2;
    const rows = teams.map((a) =>
      row(
        a,
        teams.map((b): Cell => {
          if (a === b) return { n: mine.get(a.id)!.length, self: true };
          const n = met(a.id, b.id);
          if (n > median && n - min >= 2) return { n, flag: "more" };
          if (n < median && max - n >= 2) return { n, flag: "fewer" };
          return { n };
        }),
      ),
    );
    return { title, cols: teams.map((t) => ({ label: t.name, title: t.name })), rows, off: offIn(rows) / 2, pairs: true };
  };

  const opponentGrids = setup.hasDivisions
    ? [...Map.groupBy(setup.teams, (t) => t.division)].map(([id, teams], i) =>
        opponents(`Opponents · ${id === null ? "No division" : `Division ${i + 1}`}`, teams),
      )
    : [opponents("Opponents", setup.teams)];

  // A court can be named with its venue on a night that has two, and without it on a night that has one
  const places = new Map<string, { label: string; days: Set<number> }>();
  for (const n of setup.nights) {
    for (const p of n.places) {
      const seen = places.get(p.key) ?? { label: p.label, days: new Set<number>() };
      if (p.label.length > seen.label.length) seen.label = p.label;
      seen.days.add(dayOf(n.date));
      places.set(p.key, seen);
    }
  }
  const labels = [...places.values()].map((p) => p.label);
  const courts = [...places].map(([key, { label, days }]) => ({
    key,
    // shortcut: two venues on different weekdays share court names, told apart by day; use the venue once Place carries it
    label: labels.filter((l) => l === label).length > 1 ? `${label} (${[...days].map((d) => WEEKDAYS[d]).join(", ")})` : label,
  }));
  const times = [...new Set(setup.nights.flatMap((n) => n.slots.map((s) => s.time)))].sort();
  const weeks = [...new Set(setup.nights.map((n) => mondayOf(n.date)))].sort();
  const days = [...new Set(setup.nights.map((n) => dayOf(n.date)))].sort();

  // Games and byes are compared with the average of the team's own division: divisions can differ in size
  const played = new Set(placed.flatMap((g) => (g.night ? [g.night.dayId] : [])));
  const stats = setup.teams.map((t) => {
    const own = mine.get(t.id)!;
    const order = own.filter((g) => g.night).sort((a, b) => a.night!.at - b.night!.at || (a.time ?? "").localeCompare(b.time ?? ""));
    const longest = (keys: (string | undefined)[]) => {
      let run = 0;
      return Math.max(0, ...keys.map((k, i) => (run = k === undefined ? 0 : k === keys[i - 1] ? run + 1 : 1)));
    };
    return {
      team: t,
      games: own.length,
      byes: played.size - new Set(order.map((g) => g.night!.dayId)).size,
      home: own.filter((g) => g.home === t.id).length,
      sameTime: longest(order.map((g) => g.time)),
      sameCourt: longest(order.map((g) => g.place)),
    };
  });
  const summary = stats.map((s) => {
    const peers = stats.filter((p) => !setup.hasDivisions || p.team.division === s.team.division);
    const average = (key: "games" | "byes") => sum(peers.map((p) => p[key])) / peers.length;
    // With one time or court, every game is on it
    const run = (n: number, choices: number): Cell => (n >= 3 && choices > 1 ? { n, flag: "more" } : { n });
    return row(s.team, [
      flagFor(s.games, average("games")),
      flagFor(s.byes, average("byes")),
      flagFor(s.home, s.games / 2),
      flagFor(s.games - s.home, s.games / 2),
      run(s.sameTime, times.length),
      run(s.sameCourt, courts.length),
    ]);
  });

  return [
    ...opponentGrids,
    ...spread("Courts", courts, (g) => g.place),
    ...spread(
      "Times",
      times.map((t) => ({ key: t, label: clock(t) })),
      (g) => g.time,
    ),
    ...spread(
      "Weeks",
      weeks.map((w, i) => ({ key: w, label: String(i + 1), title: `Week of ${shortDate(w)}` })),
      (g) => g.night && mondayOf(g.night.date),
    ),
    ...spread(
      "Weekdays",
      days.map((d) => ({ key: String(d), label: WEEKDAYS[d] })),
      (g) => g.night && String(dayOf(g.night.date)),
    ),
    {
      title: "Summary",
      cols: [
        { label: "Games" },
        { label: "Byes" },
        { label: "Home" },
        { label: "Away" },
        { label: "Same time", title: "Longest run of games at the same time" },
        { label: "Same court", title: "Longest run of games on the same court" },
      ],
      rows: summary,
      off: offIn(summary),
    },
  ];
}
