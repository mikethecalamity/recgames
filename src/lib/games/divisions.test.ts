import { expect, it } from "vitest";
import { asCounted, crossDivision, divisionKeys, divisionNames, groups, type Divisions } from "./divisions";
import { countedMatches, standingsMatches } from "./season-playoffs";
import { standings } from "./standings";

const list = [
  { id: "n", name: "North" },
  { id: "s", name: "South" },
];
const divisions = (counts: boolean): Divisions => ({
  list,
  counts,
  of: new Map([
    ["n1", "n"],
    ["n2", "n"],
    ["s1", "s"],
    ["s2", "s"],
    ["new", null],
  ]),
});
/** Home wins every set */
const game = (home: string, away: string, over = {}) => ({
  home_team_id: home,
  away_team_id: away,
  status: "final",
  format: "fixed",
  sets: 2,
  match_sets: [
    { home_points: 25, away_points: 20 },
    { home_points: 25, away_points: 20 },
  ],
  ...over,
});
const teams = ["n1", "n2", "s1", "s2"].map((id) => ({ id }));
const tables = (d: Divisions, rows: ReturnType<typeof game>[]) =>
  Object.fromEntries(
    groups(d, teams).map((g) => [
      g.division!.name,
      standings(
        g.teams.map((t) => t.id),
        standingsMatches(countedMatches(asCounted(d, rows)), false),
      ).map((r) => `${r.team} ${r.wins}-${r.losses}`),
    ]),
  );

it("counts a cross-division game for both teams, each in its own table, or for neither", () => {
  const rows = [game("n1", "n2"), game("s1", "s2"), game("s2", "n1")];
  expect(tables(divisions(true), rows)).toEqual({ North: ["n1 1-1", "n2 0-1"], South: ["s1 1-0", "s2 1-1"] });
  expect(tables(divisions(false), rows)).toEqual({ North: ["n1 1-0", "n2 0-1"], South: ["s1 1-0", "s2 0-1"] });
});

it("knows a cross-division game, and leaves playoffs and seasons without divisions alone", () => {
  const d = divisions(false);
  expect([crossDivision(d, "n1", "s1"), crossDivision(d, "n1", "n2"), crossDivision(d, "n1", "new"), crossDivision(d, "n1", null)]).toEqual(
    [true, false, false, false],
  );
  expect(crossDivision(null, "n1", "s1")).toBe(false);
  const final = [game("n1", "s1", { bracket_id: "b" })];
  expect(asCounted(d, final)).toEqual(final);
  expect(asCounted(null, final)).toBe(final);
});

it("makes one table a division, then the teams without one; one for all without divisions", () => {
  const all = [...teams, { id: "new" }];
  expect(groups(divisions(true), all).map((g) => [g.division?.name, g.teams.length])).toEqual([
    ["North", 2],
    ["South", 2],
    [undefined, 1],
  ]);
  expect(groups(null, all)).toEqual([{ division: null, teams: all }]);
});

it("names each division in the address, and both under a cross-division game", () => {
  const keys = (...names: string[]) => divisionKeys(names.map((name) => ({ id: name, name })));
  expect(keys("North", "Co-Ed Rec")).toEqual(["north", "co-ed-rec"]);
  expect(keys("A+", "A", "女子", "1")).toEqual(["a", "2", "3", "4"]);
  expect(divisionNames(divisions(true), "n1", "s1")).toEqual({ home: "North", away: "South" });
  expect(divisionNames(divisions(true), "n1", "n2")).toBeNull();
});
