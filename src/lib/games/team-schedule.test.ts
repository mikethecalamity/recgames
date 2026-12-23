import { describe, expect, it } from "vitest";
import { playoffNights, type NightGame } from "./team-schedule";

const TOILET = "2027-04-20";
const FINALS = "2027-04-27";
const game = (bracket_key: string, day_id: string, time: string, sets: number, over: Partial<NightGame> = {}): NightGame => ({
  bracket_key,
  day_id,
  starts_at: `${day_id}T${time}:00.000Z`,
  status: "scheduled",
  home_team_id: null,
  away_team_id: null,
  winner_team_id: null,
  home_source: { kind: "seed", seed: 1 },
  away_source: { kind: "seed", seed: 2 },
  sets,
  ...over,
});
const half = (g: NightGame) => g.sets * 30;
const nights = (games: NightGame[], team = "herons") =>
  playoffNights(games, team, half).map((n) => [n.day, n.startsAt?.slice(11, 16) ?? null, n.minutes, n.brackets.join("+")]);

describe("playoffNights", () => {
  // The Toilet Bowl's winner goes on to the Finals
  const toilet = (over: Partial<NightGame> = {}) => game("toilet:W1", TOILET, "18:30", 1, over);
  const semi = (over: Partial<NightGame> = {}) =>
    game("finals:W1", FINALS, "18:30", 3, { away_source: { kind: "winner", match: "toilet:W1" }, ...over });
  const final = (over: Partial<NightGame> = {}) =>
    game("finals:F1", FINALS, "20:00", 5, { away_source: { kind: "winner", match: "finals:W1" }, ...over });

  it("holds each night, from its first game to the end of its last", () => {
    expect(nights([toilet(), semi(), final()])).toEqual([
      [TOILET, "18:30", 30, "toilet"],
      [FINALS, "18:30", 240, "finals"],
    ]);
  });

  it("makes one entry of brackets sharing a night, and one per night of a bracket over several", () => {
    const gold = (day: string, n: number) => game(`gold:W${n}`, day, "18:30", 2);
    expect(nights([gold(TOILET, 1), game("silver:W1", TOILET, "19:30", 2), gold(FINALS, 2)])).toEqual([
      [TOILET, "18:30", 120, "gold+silver"],
      [FINALS, "18:30", 60, "gold"],
    ]);
  });

  it("gives way to the team's own game, and keeps only nights they can still reach", () => {
    const seeded = { home_team_id: "herons", away_team_id: "owls" };
    expect(nights([toilet(seeded), semi(), final()])).toEqual([[FINALS, "18:30", 240, "finals"]]);
    // Won: in the semifinal. Lost: out
    const won = toilet({ ...seeded, winner_team_id: "herons" });
    expect(nights([won, semi({ home_team_id: "jays", away_team_id: "herons" }), final()])).toEqual([]);
    expect(nights([won, semi({ home_team_id: "jays", away_team_id: "herons" }), final()], "owls")).toEqual([]);
  });

  it("doesn't hold a night for a team seeded past it", () => {
    expect(nights([toilet(), semi({ home_team_id: "jays" }), final()], "jays")).toEqual([]);
  });

  it("is all day until a game has a time, and skips cancelled games and second finals that aren't needed", () => {
    expect(nights([toilet({ starts_at: null })])).toEqual([[TOILET, null, 0, "toilet"]]);
    expect(nights([toilet({ status: "cancelled" })])).toEqual([]);
    // Their own game that night was cancelled: it shows as that, with no placeholder beside it
    expect(nights([toilet({ status: "cancelled", home_team_id: "herons" }), game("toilet:W2", TOILET, "19:00", 1)])).toEqual([]);
    const first = final({ home_team_id: "jays", away_team_id: "owls", winner_team_id: "jays" });
    const second = game("finals:F2", FINALS, "22:30", 5, { if_necessary: true, home_source: { kind: "winner", match: "finals:F1" } });
    expect(nights([first, second], "jays")).toEqual([]);
  });
});
