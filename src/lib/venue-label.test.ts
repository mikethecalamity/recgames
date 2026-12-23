import { describe, expect, it } from "vitest";
import { loadCsv } from "./games/schedule-load";
import { scheduleCsv, type ExportGame } from "./games/schedule-export";
import type { Setup } from "./games/season-build";
import { sportOf } from "./games/sports";
import { planImport, splitVenue, type KnownVenue } from "./season-import";
import { byTimeThenVenue, venueLabel } from "./venue-label";

const rp = { name: "Riverside Park", nickname: "RP" };

it("names a venue and its place once", () => {
  expect(venueLabel(rp, "Court 1")).toBe("RP Court 1");
  expect(venueLabel(rp, "RP Court 1")).toBe("RP Court 1");
  expect(venueLabel(rp, "Court 1 Riverside Park")).toBe("Court 1 Riverside Park");
  expect(venueLabel({ name: "Gym", nickname: null }, "Field 2")).toBe("Gym Field 2");
  expect(venueLabel(rp)).toBe("RP");
  expect(venueLabel(null, "Court 1")).toBe("Court 1");
});

it("splits a venue column into the venue and its place", () => {
  const known: KnownVenue[] = [
    { id: "a", ...rp, courts: [{ id: "c", name: "Center Court" }] },
    { id: "b", name: "RP North", courts: [] },
  ];
  const split = (s: string) => Object.values(splitVenue(s, known));
  expect(split("RP Court 1")).toEqual(["Riverside Park", "Court 1"]);
  expect(split("Riverside Park Center Court")).toEqual(["Riverside Park", "Center Court"]);
  expect(split("RP North Court 1")).toEqual(["RP North", "Court 1"]);
  expect(split("rp")).toEqual(["rp", ""]);
  expect(split("Riverside Park Annex")).toEqual(["Riverside Park Annex", ""]);
  expect(split("Eastside Gym Field 2")).toEqual(["Eastside Gym", "Field 2"]);
  expect(split("Court 1")).toEqual(["", "Court 1"]);
  expect(split("Tennis Court")).toEqual(["Tennis Court", ""]);
});

it("loads its own export back, courts and all", () => {
  const place = (n: number) => ({
    key: `c${n}`,
    courtId: `c${n}`,
    label: `RP Court ${n}`,
    venue: ["Riverside Park", "RP"],
    court: `Court ${n}`,
  });
  const setup: Setup = {
    teams: ["Otters", "Herons", "Foxes", "Wrens"].map((name) => ({ id: name, name })),
    nights: [{ dayId: "d", date: "2027-01-05", slots: [{ id: "s", time: "18:30" }], places: [place(1), place(2)] }],
    apart: [],
    requests: [],
  };
  const game = (n: number, home: string, away: string): ExportGame => ({
    ...{ date: "2027-01-05", time: "18:30", venue: `RP Court ${n}`, court: `Court ${n}`, bracket: null, home, away },
    ...{ status: "scheduled", sets: [], winner: null, week: 1 },
  });
  const csv = scheduleCsv([game(1, "Otters", "Herons"), game(2, "Foxes", "Wrens")], "sets", 3);
  expect(csv.split("\r\n")[0]).toBe("Date,Time,Venue,Type,Home,Away,Status,Set 1,Set 2,Set 3");
  const plan = loadCsv(setup, csv, sportOf("volleyball"));
  expect(plan.places).toEqual([]);
  expect(plan.games?.map((g) => g.place)).toEqual(["c1", "c2"]);
});

it("imports a season with one venue column or two", () => {
  const plan = (head: string, wheres: string[]) =>
    planImport({
      ...{
        scheduleCsv: [head, ...wheres.map((w, i) => `2027-01-0${1 + (i % 7)},${18 + Math.floor(i / 7)}:00,${w},A,B`)].join("\n"),
        teamsCsv: "",
      },
      ...{ sport: sportOf("volleyball"), leagueFormat: { kind: "fixed", sets: 3 }, venues: [], players: [], answers: {} },
    } as Parameters<typeof planImport>[0]);
  // 21 courts at 3 parks isn't 21 venues
  const parks = ["Alder", "Birch", "Cedar"].flatMap((p) => Array.from({ length: 7 }, (_, i) => `${p} Park Court ${i + 1}`));
  const one = plan("Date,Time,Venue,Home,Away", parks);
  expect(one.errors.map((e) => e.message)).toEqual([]);
  expect([one.venues.length, one.courts.length]).toEqual([3, 21]);
  const two = plan("Date,Time,Venue,Court,Home,Away", ["Riverside Field 2,Court 1", "Riverside Field 2,"]);
  expect(two.venues.map((v) => v.name)).toEqual(["Riverside Field 2"]);
});

describe("byTimeThenVenue", () => {
  it("goes by time, then Court 1, 2, 10, whatever the ids are", () => {
    const venue = new Map([
      ["z", "RP Court 1"],
      ["m", "RP Court 2"],
      ["a", "RP Court 10"],
    ]);
    const g = (starts_at: string | null, court_id: string | null) => ({ starts_at, court_id });
    const games = [
      g(null, "z"),
      g("2027-01-05T19:30", "z"),
      g("2027-01-05T18:30", null),
      ...["a", "m", "z"].map((c) => g("2027-01-05T18:30", c)),
    ];
    expect(games.sort(byTimeThenVenue((g) => venue.get(g.court_id ?? ""))).map((x) => [x.starts_at?.slice(11), x.court_id])).toEqual([
      ["18:30", "z"],
      ["18:30", "m"],
      ["18:30", "a"],
      ["18:30", null],
      ["19:30", "z"],
      [undefined, "z"],
    ]);
  });
});
