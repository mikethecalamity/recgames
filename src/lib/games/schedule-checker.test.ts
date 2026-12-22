import { describe, expect, it } from "vitest";
import { addDays } from "./dates";
import { roundRobin } from "./round-robin";
import { scheduleGrids } from "./schedule-checker";
import type { Game, Night, Setup, Team } from "./season-build";

const NAMES = ["Otters", "Comets", "Pines", "Larks", "Foxes", "Herons", "Moles", "Wrens", "Badgers", "Newts"];
const teamsOf = (n: number, division: (i: number) => string | null = () => null): Team[] =>
  NAMES.slice(0, n).map((name, i) => ({ id: name, name, division: division(i) }));

/** Two times, two courts; `gaps` are the days from Monday that play each week */
function setupOf(teams: Team[], weeks: number, gaps = [0], hasDivisions = false): Setup {
  const nights: Night[] = Array.from({ length: weeks }, (_, w) =>
    gaps.map((gap) => ({
      dayId: `w${w}d${gap}`,
      date: addDays("2027-03-01", w * 7 + gap),
      slots: [
        { id: "early", time: "18:00" },
        { id: "late", time: "19:00" },
      ],
      places: ["c1", "c2"].map((key, i) => ({ key, courtId: key, label: `Court ${i + 1}` })),
    })),
  ).flat();
  return { teams, hasDivisions, nights, apart: [], requests: [] };
}

const rounds = (teams: Team[]) =>
  roundRobin(
    teams.map((t) => t.id),
    { cycles: 2 },
  );

const orders = (list: number[]): number[][] =>
  list.length ? list.flatMap((x) => orders(list.filter((y) => y !== x)).map((rest) => [x, ...rest])) : [[]];

/** A round a night, each night's games in whichever times and courts keep every team most even */
function gamesOf(setup: Setup): Game[] {
  const all = rounds(setup.teams);
  const seen = new Map<string, number>();
  return setup.nights.flatMap((night, n) => {
    const round = all[n % all.length].games.slice(0, 4);
    const keys = (cells: number[]) =>
      round.flatMap((g, i) => [g.home, g.away].flatMap((t) => [`${t} time ${cells[i] >> 1}`, `${t} court ${cells[i] % 2}`]));
    const cost = (cells: number[]) => keys(cells).reduce((sum, k) => sum + (seen.get(k) ?? 0), 0);
    const best = orders([0, 1, 2, 3])
      .map((o) => o.slice(0, round.length))
      .sort((a, b) => cost(a) - cost(b))[0];
    for (const k of keys(best)) seen.set(k, (seen.get(k) ?? 0) + 1);
    return round.map((g, i) => ({
      night: night.dayId,
      slot: night.slots[best[i] >> 1].id,
      place: `c${(best[i] % 2) + 1}`,
      home: g.home,
      away: g.away,
    }));
  });
}

const titles = (setup: Setup, games: Game[]) => scheduleGrids(setup, games).map((g) => g.title);
const grid = (setup: Setup, games: Game[], title: string) => scheduleGrids(setup, games).find((g) => g.title === title)!;
const off = (setup: Setup, games: Game[]) => Object.fromEntries(scheduleGrids(setup, games).map((g) => [g.title, g.off]));

describe("scheduleGrids", () => {
  const eight = setupOf(teamsOf(8), 14);
  const games = gamesOf(eight);

  it("calls 8 teams over 14 weeks even", () => {
    expect(off(eight, games)).toMatchObject({ Opponents: 0, Courts: 0, Times: 0, Weeks: 0 });
    expect(titles(eight, games)).toEqual(["Opponents", "Courts", "Times", "Weeks", "Summary"]);
    const opponents = grid(eight, games, "Opponents");
    expect(opponents.rows[0].cells.map((c) => c.n)).toEqual([14, 2, 2, 2, 2, 2, 2, 2]);
    expect(opponents.rows[0].cells[0].self).toBe(true);
  });

  it("doesn't flag 12 weeks, where some pairs meet once and others twice", () => {
    const setup = setupOf(teamsOf(8), 12);
    const opponents = grid(setup, gamesOf(setup), "Opponents");
    expect(new Set(opponents.rows.flatMap((r) => r.cells.filter((c) => !c.self).map((c) => c.n)))).toEqual(new Set([1, 2]));
    expect(opponents.off).toBe(0);
  });

  it("flags a pair that meets 2 more than another", () => {
    const [a, b] = [games[0].home, games[0].away];
    // Third and fourth meetings in place of two other games
    const changed = games.map((g, i) => (i === 4 || i === 8 ? { ...g, home: a, away: b } : g));
    const row = grid(eight, changed, "Opponents").rows.find((r) => r.id === a)!;
    expect(row.cells[eight.teams.findIndex((t) => t.id === b)]).toMatchObject({ flag: "more" });
  });

  it("flags a team stuck on one court and time, with the run", () => {
    const changed = games.map((g) => (g.home === "Otters" || g.away === "Otters" ? { ...g, slot: "early", place: "c1" } : g));
    expect(grid(eight, changed, "Courts").rows[0].cells.map((c) => c.flag)).toEqual(["more", "fewer"]);
    expect(grid(eight, changed, "Times").rows[0].cells.map((c) => c.flag)).toEqual(["more", "fewer"]);
    expect(grid(eight, changed, "Summary").rows[0].cells.slice(4)).toEqual([
      { n: 14, flag: "more" },
      { n: 14, flag: "more" },
    ]);
  });

  it("counts byes with 10 teams and doesn't flag them as uneven", () => {
    const setup = setupOf(teamsOf(10), 9);
    const made = gamesOf(setup);
    const summary = grid(setup, made, "Summary");
    expect(summary.rows.map((r) => r.cells[0].n + r.cells[1].n)).toEqual(Array(10).fill(9));
    expect(summary.rows.some((r) => r.cells[1].n > 0)).toBe(true);
    expect(grid(setup, made, "Weeks").off).toBe(0);
  });

  it("splits two game days a week into weeks and weekdays", () => {
    const setup = setupOf(teamsOf(8), 7, [0, 2]);
    const made = gamesOf(setup);
    const weeks = grid(setup, made, "Weeks");
    expect(weeks.cols.map((c) => c.label)).toEqual(["1", "2", "3", "4", "5", "6", "7"]);
    expect(weeks.rows[0].cells.map((c) => c.n)).toEqual(Array(7).fill(2));
    const days = grid(setup, made, "Weekdays");
    expect(days.cols.map((c) => c.label)).toEqual(["Mon", "Wed"]);
    expect(days.rows[0].cells.map((c) => c.n)).toEqual([7, 7]);
    expect(days.off).toBe(0);
  });

  it("leaves out a grid with only one column", () => {
    const one: Setup = { ...eight, nights: eight.nights.map((n) => ({ ...n, slots: [n.slots[0]], places: [n.places[0]] })) };
    const made = games.map((g) => ({ ...g, slot: "early", place: "c1" }));
    expect(titles(one, made)).toEqual(["Opponents", "Weeks", "Summary"]);
    // Every run is on the only time and court: nothing to flag
    expect(grid(one, made, "Summary").off).toBe(0);
    const missing = made.map((g, i) => (i ? g : { ...g, place: "" }));
    expect(grid(one, missing, "Courts").cols.map((c) => c.label)).toEqual(["Court 1", "Not set"]);
  });

  it("puts a game missing its court under Not set, still in the total", () => {
    const changed = games.map((g, i) => (i ? g : { ...g, place: "" }));
    const courts = grid(eight, changed, "Courts");
    expect(courts.cols.map((c) => c.label)).toEqual(["Court 1", "Court 2", "Not set"]);
    expect(courts.rows.find((r) => r.id === games[0].home)!.cells[2].n).toBe(1);
    expect(grid(eight, changed, "Summary").rows.map((r) => r.cells[0].n)).toEqual(Array(8).fill(14));
    expect(grid(eight, changed, "Times").cols).toHaveLength(2);
  });

  it("shows opponents per division", () => {
    const setup = setupOf(
      teamsOf(8, (i) => (i < 4 ? "a" : "b")),
      6,
      [0],
      true,
    );
    const made = [setup.teams.slice(0, 4), setup.teams.slice(4)].flatMap((teams, d) =>
      rounds(teams).flatMap((round, n) =>
        round.games.map((g, i) => ({ night: setup.nights[n].dayId, slot: d ? "late" : "early", place: `c${i + 1}`, ...g })),
      ),
    );
    const grids = scheduleGrids(setup, made).filter((g) => g.pairs);
    expect(grids.map((g) => [g.title, g.rows.length, g.off])).toEqual([
      ["Opponents · Division 1", 4, 0],
      ["Opponents · Division 2", 4, 0],
    ]);
    expect(grids[0].rows[0].cells.map((c) => c.n)).toEqual([6, 2, 2, 2]);
  });
});
