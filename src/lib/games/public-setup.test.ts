import { describe, expect, it } from "vitest";
import { publicSetup } from "./public-setup";
import { scheduleGrids } from "./schedule-checker";

const game = (more: object) => ({
  day_id: "d1",
  court_id: "c1",
  venue_id: null,
  starts_at: "2027-03-02T02:00:00Z",
  home_team_id: "a",
  away_team_id: "b",
  bracket_id: null,
  bracket_key: null,
  ...more,
});
const input = {
  teams: [
    { id: "a", name: "Otters", division_id: null, color: "#fff" },
    { id: "b", name: "Comets", division_id: null, color: "#000" },
  ],
  hasDivisions: false,
  days: [
    { id: "d1", plays_on: "2027-03-01", is_blackout: false },
    { id: "d2", plays_on: "2027-03-08", is_blackout: true },
    { id: "d3", plays_on: "2027-03-15", is_blackout: false },
  ],
  courts: new Map([
    ["c1", { name: "Court 1", venue: "RP" }],
    ["c2", { name: "Court 2", venue: "RP" }],
  ]),
  parks: new Map([["v2", "Elm Park"]]),
  timeZone: "America/Chicago",
};

describe("publicSetup", () => {
  it("keeps regular-season games on the nights, times and courts they use, and nothing else", () => {
    const { setup, games } = publicSetup({
      ...input,
      matches: [
        game({ court_id: "c2", starts_at: "2027-03-02T01:00:00Z" }),
        game({}),
        game({ bracket_key: "G:1", day_id: "d3" }),
        game({ day_id: "d2" }),
        game({ day_id: null }),
      ],
    });
    expect(games.map((g) => [g.night, g.slot, g.place])).toEqual([
      ["d1", "19:00", "c2"],
      ["d1", "20:00", "c1"],
    ]);
    expect(setup.nights).toEqual([
      {
        dayId: "d1",
        date: "2027-03-01",
        slots: [
          { id: "19:00", time: "19:00" },
          { id: "20:00", time: "20:00" },
        ],
        places: [
          { key: "c1", courtId: "c1", label: "Court 1" },
          { key: "c2", courtId: "c2", label: "Court 2" },
        ],
      },
    ]);
    expect(setup.teams[0]).toEqual({ id: "a", name: "Otters", division: null });
    expect(scheduleGrids(setup, games)[0].rows[0].cells.map((c) => c.n)).toEqual([2, 2]);
  });

  it("names the venue when there's more than one, parks included", () => {
    const { setup, games } = publicSetup({ ...input, matches: [game({}), game({ court_id: null, venue_id: "v2" })] });
    expect(setup.nights[0].places.map((p) => [p.key, p.label])).toEqual([
      ["park:v2", "Elm Park"],
      ["c1", "RP Court 1"],
    ]);
    expect(games[1].place).toBe("park:v2");
  });

  it("is empty without games", () => {
    expect(publicSetup({ ...input, matches: [] })).toMatchObject({ games: [], setup: { nights: [] } });
  });
});
