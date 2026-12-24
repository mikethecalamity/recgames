import { expect, it } from "vitest";
import { buildBrackets, describeSource, openTo } from "./brackets";
import {
  combine,
  divisionPlayoffs,
  freshPlayoffs,
  isCombined,
  parsePlayoffs,
  playoffsOutdated,
  seasonBrackets,
  separate,
  toBracketDefs,
  type PlayoffBracket,
  type PlayoffConfig,
  type SeedPick,
} from "./playoffs";
import { playoffNights, type NightGame } from "./team-schedule";

const bracket = (key: string, seeds: SeedPick[], over: Partial<PlayoffBracket> = {}): PlayoffBracket => ({
  key,
  name: key === "finals" ? "Finals" : "Toilet Bowl",
  kind: "single",
  size: seeds.length,
  thirdPlace: false,
  reset: false,
  seeds,
  format: { all: { kind: "fixed", sets: 1 } },
  schedule: { dates: [], startTime: "18:30", minutesPerSet: 30 },
  ...over,
});
const seeds = (...list: number[]) => list.map((seed): SeedPick => ({ kind: "seed", seed }));
const names = ["North", "South"];
const sizes = (...teams: number[]) => teams.map((n, i) => ({ name: names[i] ?? "East", teams: n }));
const firstRound = (config: PlayoffConfig) => {
  const built = buildBrackets(toBracketDefs(config));
  return built
    .filter((m) => m.part === "winners" && m.round === 1)
    .map((m) => [m.home, m.away].map((s) => describeSource(s, built, undefined, undefined, names)).join(" v "));
};

it("seeds two divisions in turn, so the first round is played across them", () => {
  expect(firstRound(combine([bracket("finals", seeds(1, 2, 3, 4))], 2))).toEqual(["1st, North v 2nd, South", "1st, South v 2nd, North"]);
  expect(firstRound(combine([bracket("finals", seeds(1, 2, 3, 4, 5, 6, 7, 8))], 2)).sort()).toEqual([
    "1st, North v 4th, South",
    "1st, South v 4th, North",
    "2nd, North v 3rd, South",
    "2nd, South v 3rd, North",
  ]);
});

it("goes back to one list of seeds, and survives being saved", () => {
  const plain = [
    bracket("toilet-bowl", seeds(5, 6, 7)),
    bracket("finals", [...seeds(1, 2, 3), { kind: "championOf", bracket: "toilet-bowl" }]),
  ];
  for (const n of [2, 3]) expect(separate(combine(plain, n))).toEqual(plain);
  const both = combine(plain, 2);
  expect(parsePlayoffs(JSON.parse(JSON.stringify(both)))).toEqual(both);
  expect([isCombined(plain), isCombined(both)]).toEqual([false, true]);
  // Divisions off: nothing about a season without them changes
  expect(divisionPlayoffs(plain, null)).toBe(plain);
  expect(divisionPlayoffs(both, null)).toEqual(plain);
  expect(() => parsePlayoffs([bracket("finals", [{ kind: "seed", seed: 1, division: -1 }, ...seeds(2)])])).toThrow("isn't valid");
});

it("gives each division its own brackets when they aren't combined", () => {
  const setup = [
    bracket("toilet-bowl", seeds(4, 5)),
    bracket("finals", [...seeds(1, 2, 3), { kind: "championOf", bracket: "toilet-bowl" }]),
  ];
  const { config } = seasonBrackets(setup, 9, sizes(5, 4));
  // South has no fifth team: its fourth goes straight to the finals
  expect(config.map((b) => [b.key, b.name, b.size])).toEqual([
    ["toilet-bowl-d1", "North · Toilet Bowl", 2],
    ["finals-d1", "North · Finals", 4],
    ["finals-d2", "South · Finals", 4],
  ]);
  expect(config[1].seeds[3]).toEqual({ kind: "championOf", bracket: "toilet-bowl-d1" });
  expect(config[2].seeds.every((s) => s.kind === "seed" && s.division === 1)).toBe(true);
  // Not cut down while some teams have no division
  expect(seasonBrackets(setup, 9, sizes(4, 4)).config).toHaveLength(4);
  expect(() => divisionPlayoffs([bracket("finals", [{ kind: "team", team: "a" }, ...seeds(1)])], sizes(4, 4))).toThrow("picked by name");
});

it("leaves out a seed its division has no team for", () => {
  const both = combine([bracket("finals", seeds(1, 2, 3, 4, 5, 6, 7, 8))], 2);
  const { config } = seasonBrackets(both, 8, sizes(5, 3));
  expect(config[0].size).toBe(7);
  const saved = buildBrackets(toBracketDefs(config));
  expect(playoffsOutdated(config, saved)).toBe(false);
  // A team changed division, or the brackets were made before there were any
  expect(playoffsOutdated(seasonBrackets(both, 8, sizes(4, 4)).config, saved)).toBe(true);
  expect(playoffsOutdated(config, buildBrackets(toBracketDefs([bracket("finals", seeds(1, 2, 3, 4, 5, 6, 7))])))).toBe(true);
});

it("puts a division's seed in place of a team picked by hand, for a new season", () => {
  const config = combine([bracket("finals", [...seeds(1, 2, 3), { kind: "team", team: "a" }])], 2);
  expect(freshPlayoffs(config)[0].seeds[3]).toEqual({ kind: "seed", seed: 2, division: 1 });
});

it("knows which division can still get into a game, for the calendar and the season page", () => {
  const { config } = seasonBrackets([bracket("finals", seeds(1, 2, 3, 4))], 8, sizes(4, 4));
  const built = buildBrackets(toBracketDefs(config));
  const final = built.find((m) => m.bracket === "finals-d2" && m.round === 2)!;
  expect([openTo(0, final, built), openTo(1, final, built)]).toEqual([false, true]);
  const games = built.map(
    (m): NightGame => ({
      bracket_key: m.key,
      day_id: m.bracket,
      starts_at: null,
      status: "scheduled",
      home_team_id: null,
      away_team_id: null,
      winner_team_id: null,
      home_source: m.home,
      away_source: m.away,
      sets: 1,
    }),
  );
  expect(playoffNights(games, "team", () => 30, 1).map((n) => n.day)).toEqual(["finals-d2"]);
  expect(playoffNights(games, "team", () => 30).map((n) => n.day)).toEqual(["finals-d1", "finals-d2"]);
});
