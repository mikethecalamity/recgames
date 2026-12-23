import { describe, expect, it } from "vitest";
import { loadCsv, NONE } from "./schedule-load";
import { keepIds, type Game, type Setup } from "./season-build";
import { sportOf } from "./sports";

const sport = sportOf("volleyball");
const teams = ["Net Gains (Maya)", "Spike Lee", "Sand Crabs", "Block Party"];
const dates = ["2027-01-05", "2027-01-12"];
const setup: Setup = {
  teams: teams.map((name, i) => ({ id: `t${i}`, name })),
  nights: dates.map((date, i) => ({
    dayId: `d${i}`,
    date,
    slots: [{ id: "early", time: "18:30" }],
    places: [1, 2].map((c) => ({ key: `c${c}`, courtId: `c${c}`, label: `Court ${c}`, court: `Court ${c}`, venue: ["Northside Gym"] })),
  })),
  apart: [],
  requests: [],
};
const csv = (rows: string[]) => ["Date,Time,Court,Type,Home,Away,Set 1", ...rows].join("\n");
const clean = [
  "2027-01-05,18:30,Court 1,Match,Net Gains (Maya),Spike Lee,",
  "2027-01-05,18:30,Court 2,Match,Sand Crabs,Block Party,",
  "2027-01-12,18:30,Court 1,Match,Sand Crabs,Net Gains (Maya),",
  "2027-01-12,18:30,Court 2,Match,Block Party,Spike Lee,",
];

describe("loading a CSV into a season", () => {
  it("takes a clean file as it is, with nothing to ask", () => {
    const plan = loadCsv(setup, csv(clean), sport);
    expect(plan).toMatchObject({ errors: [], teams: [], places: [], unplaced: 0, playoffs: 0, scored: 0, ready: true });
    expect(plan.games[0]).toEqual({ night: "d0", slot: "early", place: "c1", home: "t0", away: "t1", locked: true });
    expect(plan.games).toHaveLength(4);
  });

  it("matches loose team names, and asks about a typo with it preselected", () => {
    const plan = loadCsv(setup, csv(["2027-01-05,18:30,Court 1,Match,Net Gains,Spike Le,"]), sport);
    expect(plan.teams).toMatchObject([{ label: "Spike Le", choice: "t1" }]);
    expect(plan.games).toMatchObject([{ home: "t0", away: "t1" }]);
  });

  it("knows a venue and court written as one", () => {
    const rows = clean.map((r) => r.replace("Court ", "Northside Gym Court "));
    expect(loadCsv(setup, csv(rows), sport)).toMatchObject({ places: [], ready: true });
  });

  it("preselects a court named differently", () => {
    const rows = clean.map((r) => r.replace("Court ", "Ct "));
    const plan = loadCsv(setup, csv(rows), sport);
    expect(plan.places.map((q) => q.choice)).toEqual(["c1", "c2"]);
    expect(plan.ready).toBe(true);
    expect(plan.games).toHaveLength(4);
  });

  it("names a missing date and counts its games", () => {
    const plan = loadCsv(setup, csv([...clean, "2027-01-19,18:30,Court 1,Match,Spike Lee,Sand Crabs,"]), sport);
    expect(plan).toMatchObject({ unplaced: 1, missing: { dates: ["2027-01-19"] } });
    expect(plan.games).toHaveLength(4);
  });

  it("names a missing team, without giving it another team's place", () => {
    const plan = loadCsv(setup, csv([...clean.slice(0, 3), "2027-01-12,18:30,Court 2,Match,Ace Ventura,Spike Lee,"]), sport);
    expect(plan).toMatchObject({ unplaced: 1, missing: { teams: ["Ace Ventura"] }, teams: [{ choice: NONE }] });
    const chosen = loadCsv(setup, csv(clean), sport, { teams: { "spike lee": "t2" } });
    expect(chosen.errors[0].message).toContain("two teams in the file");
    expect(chosen.ready).toBe(false);
  });

  it("refuses a clash", () => {
    const court = loadCsv(setup, csv([clean[0], clean[1].replace("Court 2", "Court 1")]), sport);
    expect(court.errors.length).toBeGreaterThan(0);
    const team = loadCsv(setup, csv([clean[0], "2027-01-05,18:30,Court 2,Match,Net Gains (Maya),Block Party,"]), sport);
    expect(team.errors[0].message).toContain("already plays");
  });

  it("leaves out playoff games and scores", () => {
    const rows = [clean[0] + "25-20", clean[1], "2027-01-12,18:30,Court 1,Gold Final,Spike Lee,Sand Crabs,"];
    const plan = loadCsv(setup, csv(rows), sport);
    expect(plan).toMatchObject({ playoffs: 1, scored: 1, ready: true });
    expect(plan.games).toHaveLength(2);
  });

  it("keeps the file's exhibitions", () => {
    const plan = loadCsv(setup, csv([clean[0].replace("Match", "Exhibition"), ...clean.slice(1)]), sport);
    expect(plan.games.map((g) => !!g.exhibition)).toEqual([true, false, false, false]);
    expect(plan.scored).toBe(0);
  });

  it("keeps a saved game's id when the file has the same game", () => {
    const saved: Game[] = [{ id: "m1", night: "d1", slot: "early", place: "c2", home: "t0", away: "t1" }];
    const games = keepIds(setup, saved, loadCsv(setup, csv(clean), sport).games);
    expect(games.find((g) => g.id === "m1")).toMatchObject({ night: "d0", home: "t0", away: "t1" });
    expect(games.filter((g) => g.id)).toHaveLength(1);
  });
});
