import { describe, expect, it } from "vitest";
import {
  channelsFor,
  clockTime,
  dueNow,
  effectiveScorecards,
  linkNights,
  nextOut,
  nextOutLine,
  nightOf,
  reminders,
  reminderText,
  scorecards,
  whoLine,
  scorecardText,
  type ScorecardSettings,
  type SendGame,
  type SendPeople,
} from "./scorecard-send";
import { zonedInstant } from "./links";

const ZONE = "America/New_York";
const at = (night: string, time: string) => zonedInstant(night, time, ZONE).toISOString();
const game = (id: string, night: string, time: string, over: Partial<SendGame> = {}): SendGame => ({
  id,
  night,
  startsAt: at(night, time),
  dayId: night,
  courtId: "c1",
  home: "kites",
  away: "terns",
  off: false,
  ...over,
});
const people: SendPeople = {
  roster: [
    { playerId: "ana", teamId: "kites", isCaptain: true },
    { playerId: "bo", teamId: "kites", isCaptain: false },
    { playerId: "cy", teamId: "terns", isCaptain: true },
    { playerId: "dee", teamId: "gulls", isCaptain: true },
  ],
  officials: [{ officialId: "o1", playerId: "ref" }],
  assignments: [{ officialId: "o1" }],
};
const settings = (over: Partial<ScorecardSettings> = {}): ScorecardSettings => ({
  entry: ["captains"],
  lead: 15,
  remind: 18,
  refs: "night",
  playoffs: "assigned",
  days: 7,
  channel: "text",
  ...over,
});
const night = [game("g2", "2027-01-05", "19:30"), game("g1", "2027-01-05", "18:30")];
const who = (cards: { playerId: string }[]) => cards.map((c) => c.playerId).sort();

describe("reminders", () => {
  const due = (over: Partial<ScorecardSettings>, games: SendGame[]) =>
    reminders(settings(over), games, people, ZONE).map((c) => `${c.playerId} ${c.gameIds} ${clockTime(c.sendAt, ZONE)}`);

  it("goes once to each person with a missing score, counted from their last game", () => {
    // 7:30 PM + 18 hours
    expect(due({}, night)).toEqual(["ana g1,g2 1:30 PM", "cy g1,g2 1:30 PM"]);
    // Entering the late game doesn't bring the reminder forward
    expect(due({}, [{ ...night[0], done: true }, night[1]])).toEqual(["ana g1 1:30 PM", "cy g1 1:30 PM"]);
    expect(
      due(
        {},
        night.map((g) => ({ ...g, done: true })),
      ),
    ).toEqual([]);
    expect(
      due(
        {},
        night.map((g) => ({ ...g, off: true })),
      ),
    ).toEqual([]);
    // Half entered by an admin: nobody else can finish it
    expect(due({}, [{ ...night[0], confirmed: true }, night[1]])).toEqual(["ana g1 1:30 PM", "cy g1 1:30 PM"]);
    expect(due({ entry: ["refs"], refs: "game" }, night)).toEqual(["ref g1,g2 1:30 PM"]);
  });

  it("waits for the morning rather than text at night", () => {
    const day = (over: Partial<ScorecardSettings>, time: string) => {
      const [card] = reminders(settings(over), [game("g", "2027-01-05", time)], people, ZONE);
      return new Date(card.sendAt).toISOString();
    };
    expect(day({ remind: 6 }, "18:30")).toBe(at("2027-01-06", "08:00")); // 12:30 AM
    expect(day({ remind: 12 }, "19:30")).toBe(at("2027-01-06", "08:00")); // 7:30 AM
    expect(day({ remind: 24 }, "21:15")).toBe(at("2027-01-07", "08:00")); // 9:15 PM
    expect(day({ remind: 48 }, "18:30")).toBe(at("2027-01-07", "18:30"));
  });

  it("says how many are missing, in two plain segments at most", () => {
    const p = { name: "Sam", league: "Sandbar", night: "2027-01-05", games: 2, url: "u" };
    expect(reminderText(p)).toBe(
      "Sandbar via RecGames: Sam, scores are missing for 2 games on Tue Jan 5. Please enter them: u Reply STOP to opt out.",
    );
    expect(reminderText({ ...p, name: "", games: 1 })).toContain(
      "RecGames: A score is missing for a game on Tue Jan 5. Please enter it: u",
    );
    const long = reminderText({ ...p, name: "x".repeat(40), league: "y".repeat(80), url: `https://www.recgames.app/s/${"a".repeat(24)}` });
    expect(long.length).toBeLessThanOrEqual(306);
  });
});

describe("scorecards", () => {
  it("sends every ref that night's playoff games, and only that night's, when the league says so", () => {
    const two = { ...people, officials: [...people.officials, { officialId: "o2", playerId: "sub" }] };
    const games = [
      game("p1", "2027-04-20", "18:30", { playoffs: true }),
      game("p2", "2027-04-20", "19:30", { playoffs: true }),
      game("p3", "2027-04-27", "18:30", { playoffs: true }),
      game("p4", "2027-04-27", "19:30", { playoffs: true, home: null }),
      game("r1", "2027-04-13", "18:30"),
    ];
    const cards = (over: Partial<ScorecardSettings>) =>
      scorecards(settings({ entry: ["refs"], ...over }), games, two).map((c) => `${c.playerId} ${c.night.slice(5)} ${c.gameIds}`);
    const all = ["ref 04-13 r1", "ref 04-20 p1,p2", "sub 04-20 p1,p2", "ref 04-27 p3", "sub 04-27 p3"];
    expect(cards({ playoffs: "all" }).sort()).toEqual(all.sort());
    // A night with both kinds is one card, worded for both
    const mixed = [game("r1", "2027-04-20", "18:30"), game("p1", "2027-04-20", "19:30", { playoffs: true })];
    const both = scorecards(settings({ entry: ["refs"], playoffs: "all" }), mixed, two);
    expect(both.map((c) => [c.playerId, c.gameIds.join(), c.playoffs])).toEqual([
      ["ref", "r1,p1", true],
      ["sub", "p1", true],
    ]);
    expect(cards({ playoffs: "all", refs: "game" }).sort()).toEqual(all.sort());
    expect(cards({}).sort()).toEqual(["ref 04-13 r1", "ref 04-20 p1,p2", "ref 04-27 p3"]);
    expect(scorecards(settings({ playoffs: "all" }), games, two).some((c) => c.kind === "ref")).toBe(false);
  });
  it("goes to whoever enters scores, one a night with all their games, before the first", () => {
    const cards = scorecards(settings(), night, people);
    expect(who(cards)).toEqual(["ana", "cy"]);
    expect(cards[0]).toMatchObject({ gameIds: ["g1", "g2"], sendAt: Date.parse(at("2027-01-05", "18:15")), matchId: null });
    expect(who(scorecards(settings({ entry: ["players"] }), night, people))).toEqual(["ana", "bo", "cy"]);
    expect(who(scorecards(settings({ entry: ["coaches"] }), night, people))).toEqual([]);
  });

  it("sends refs one for the night or one per game, only when refs enter scores", () => {
    expect(scorecards(settings({ entry: ["refs"] }), night, people)).toMatchObject([{ playerId: "ref", gameIds: ["g1", "g2"] }]);
    const perGame = scorecards(settings({ entry: ["refs"], refs: "game", lead: 60 }), night, people);
    expect(perGame.map((c) => [c.matchId, c.sendAt])).toEqual([
      ["g1", Date.parse(at("2027-01-05", "17:30"))],
      ["g2", Date.parse(at("2027-01-05", "18:30"))],
    ]);
    // Captains still get one for the night
    expect(scorecards(settings({ refs: "game" }), night, people)).toHaveLength(2);
    expect(scorecards(settings({ entry: ["refs"] }), night, { ...people, officials: [] })).toEqual([]);
  });

  it("takes the ref from refFor: no ref on a court or a game means none", () => {
    const games = [game("g1", "2027-01-05", "18:30"), game("g2", "2027-01-05", "19:30", { courtId: "c2" })];
    const refs = (assignments: SendPeople["assignments"]) =>
      scorecards(settings({ entry: ["refs"] }), games, { ...people, assignments }).flatMap((c) => c.gameIds);
    expect(refs([{ officialId: "o1" }, { officialId: null, courtId: "c2" }])).toEqual(["g1"]);
    expect(refs([{ officialId: "o1" }, { officialId: null, matchId: "g1" }])).toEqual(["g2"]);
    expect(refs([{ officialId: null, courtId: "c1" }])).toEqual([]);
  });

  it("leaves out games that are off, short a team or have no time", () => {
    const bad = [
      game("a", "2027-01-05", "18:00", { off: true }),
      game("b", "2027-01-05", "18:00", { away: null }),
      game("c", "2027-01-05", "18:00", { startsAt: null }),
    ];
    expect(scorecards(settings(), bad, people)).toEqual([]);
  });

  it("is due from its time until two hours after the last game's", () => {
    const cards = scorecards(settings({ lead: 0 }), night, people);
    const t = Date.parse(at("2027-01-05", "18:30"));
    expect(dueNow(cards, t - 1)).toEqual([]);
    expect(dueNow(cards, t)).toHaveLength(2);
    expect(dueNow(cards, t + 2 * 3600_000)).toHaveLength(2);
    // The second game is an hour after the first
    expect(dueNow(cards, t + 3 * 3600_000)).toHaveLength(2);
    expect(dueNow(cards, t + 3 * 3600_000 + 1)).toEqual([]);
  });

  it("keeps the wall-clock time across daylight saving", () => {
    // Clocks go forward Sunday March 14, 2027
    const [before] = scorecards(settings(), [game("a", "2027-03-09", "18:30")], people);
    const [after] = scorecards(settings(), [game("b", "2027-03-16", "18:30")], people);
    expect([clockTime(before.sendAt, ZONE), clockTime(after.sendAt, ZONE)]).toEqual(["6:15 PM", "6:15 PM"]);
    expect([new Date(before.sendAt).toISOString(), new Date(after.sendAt).toISOString()]).toEqual([
      "2027-03-09T23:15:00.000Z",
      "2027-03-16T22:15:00.000Z",
    ]);
  });

  it("takes the night from the schedule, else the start in the league's zone", () => {
    expect(nightOf("2027-01-05", "2027-01-06T03:00:00Z", ZONE)).toBe("2027-01-05");
    expect(nightOf(null, "2027-01-06T03:00:00Z", ZONE)).toBe("2027-01-05");
    expect(nightOf(null, "2027-01-06T03:00:00Z", "UTC")).toBe("2027-01-06");
    expect(nightOf(null, null, ZONE)).toBeNull();
  });
});

describe("a ref put on a night under way", () => {
  it("still gets the card before the next game, not after the last one", () => {
    const games = ["18:00", "19:00", "20:00", "21:00"].map((t, i) => game(`g${i}`, "2027-01-05", t));
    const cards = scorecards(settings({ entry: ["refs"] }), games, people);
    expect(cards).toHaveLength(1);
    const clock = (time: string) => Date.parse(at("2027-01-05", time));
    expect(dueNow(cards, clock("20:10"))).toHaveLength(1);
    expect(dueNow(cards, clock("20:45"))).toHaveLength(1);
    expect(dueNow(cards, clock("23:00"))).toEqual([]);
  });
});

describe("what isn't sent again", () => {
  it("leaves finished and forfeited games out, so the next one is the first", () => {
    const games = [game("g1", "2027-01-05", "18:30", { done: true }), game("g2", "2027-01-05", "19:30")];
    expect(scorecards(settings(), games, people)[0]).toMatchObject({ gameIds: ["g2"], sendAt: Date.parse(at("2027-01-05", "19:15")) });
    expect(scorecards(settings(), [games[0]], people)).toEqual([]);
  });

  it("names a per-game ref scorecard by its teams, so a game made again is the same one", () => {
    const perGame = (ids: string[]) =>
      scorecards(
        settings({ entry: ["refs"], refs: "game" }),
        ids.map((id, i) => game(id, "2027-01-05", `${18 + i}:30`)),
        people,
      ).map((c) => c.game);
    expect(perGame(["a", "b"])).toEqual(["kites:terns#1", "kites:terns#2"]);
    expect(perGame(["new-a", "new-b"])).toEqual(perGame(["a", "b"]));
  });
});

describe("settings, channels and words", () => {
  it("takes the season's, then the league's, then the defaults", () => {
    const league = {
      score_entry: ["refs"],
      scorecard_lead: 30,
      scorecard_remind: 48,
      scorecard_refs: "game",
      scorecard_playoffs: "all",
      scorecard_days: 10,
      scorecard_channel: "both",
    };
    expect(effectiveScorecards(league, { scorecard_lead: 0, scorecard_days: null })).toEqual({
      entry: ["refs"],
      lead: 0,
      remind: 48,
      refs: "game",
      playoffs: "all",
      days: 10,
      channel: "both",
    });
    expect(effectiveScorecards({}, null)).toEqual({
      entry: ["captains"],
      lead: 15,
      remind: 18,
      refs: "night",
      playoffs: "assigned",
      days: 7,
      channel: "text",
    });
  });

  it("sends by the setting, what they have, and what the organization allows", () => {
    const phone = "5550100000";
    const email = "a@example.com";
    const people = {
      both: { phone, email },
      phone: { phone, email: null },
      email: { phone: null, email },
      none: { phone: null, email: null },
    };
    const all = (by: "text" | "email" | "both", ready: boolean, rule: string) =>
      Object.values(people).map((c) => channelsFor(by, c, ready, rule).join("+") || "-");
    // Each row: someone with both, only a phone, only an email, neither
    for (const rule of ["phone", "both"]) {
      expect(all("text", true, rule)).toEqual(["text", "text", "email", "-"]);
      expect(all("email", true, rule)).toEqual(["email", "-", "email", "-"]);
      expect(all("both", true, rule)).toEqual(["text+email", "text", "email", "-"]);
    }
    // Nobody is texted: the organization collects only email, or texting isn't set up
    for (const by of ["text", "email", "both"] as const) {
      expect(all(by, true, "email")).toEqual(["email", "-", "email", "-"]);
      expect(all(by, false, "phone")).toEqual(["email", "-", "email", "-"]);
    }
    expect(channelsFor("both", undefined, true, "phone")).toEqual([]);
  });

  it("says what goes out next", () => {
    const cards = scorecards(settings(), [...night, game("x", "2027-01-12", "18:30")], people);
    const next = nextOut(cards, Date.parse("2027-01-01T00:00:00Z"));
    expect(nextOutLine(next, 1, ZONE, "text", true)).toBe("Tue Jan 5, 6:15 PM, by text: 2 captains, 1 with no phone or email");
    expect(nextOutLine(next, 0, ZONE, "both", true)).toBe("Tue Jan 5, 6:15 PM, by text and email: 2 captains");
    expect(nextOutLine(next, 1, ZONE, "both", false)).toBe("Tue Jan 5, 6:15 PM, by email: 2 captains, 1 with no email");
    expect(nextOutLine(nextOut(cards, Date.parse("2027-02-01T00:00:00Z")), 0, ZONE, "text", true)).toBe("Nothing coming up.");
  });

  it("says who is getting one right now", () => {
    const cards = scorecards(settings(), night, people);
    const due = dueNow(cards, cards[0].sendAt + 60_000);
    expect(whoLine(due, 0, "text", true)).toBe("by text: 2 captains");
    expect(whoLine(due, 0, "text", false)).toBe("by email: 2 captains");
  });

  it("keeps a text to two plain segments, and a ref's to three", () => {
    const url = `https://www.recgames.app/s/${"a".repeat(24)}`;
    const p = {
      name: "Maximiliana-Józefina",
      league: "Riverside Park Recreational Volleyball Association of the North",
      night: "2027-01-05",
      first: clockTime(at("2027-01-05", "18:15"), ZONE),
      games: 2,
      ref: true,
      match: { home: "The Extremely Long Team Name Club", away: "Another Rather Long Team Name" },
      url,
    };
    const body = scorecardText(p);
    const refs = scorecardText({ ...p, schedule: `${url}/schedule` });
    expect(refs.length).toBeLessThanOrEqual(459);
    expect(refs).toContain(`Score any game: ${url}/schedule Reply STOP`);
    expect(body.length).toBeLessThanOrEqual(306);
    expect([...body].every((c) => c.charCodeAt(0) < 128)).toBe(true);
    expect(body).toContain("Reply STOP");
    expect(body.startsWith("Riverside Park Recreational Volleybal... via RecGames: ")).toBe(true);
    expect(body).toContain(" via RecGames: Maximiliana-..., you're reffing");
    const plain = { name: "Sam", league: "Sandbar", night: "2027-01-05", first: "6:15 PM", games: 2, ref: false, url: "u" };
    expect(scorecardText(plain)).toBe(
      "Sandbar via RecGames: Sam, your games Tue Jan 5, 2 games from 6:15 PM. Scores: u Reply STOP to opt out.",
    );
    expect(scorecardText({ ...plain, name: "", test: true })).toContain("Sandbar via RecGames: TEST. Your games");
  });

  it("has no refs in a league without them", () => {
    const league = { score_entry: ["refs", "captains"], has_refs: false };
    expect(effectiveScorecards(league).entry).toEqual(["captains"]);
    expect(effectiveScorecards(league, { score_entry: ["refs"] }).entry).toEqual(["captains"]);
    expect(effectiveScorecards({ ...league, has_refs: true }).entry).toEqual(["refs", "captains"]);
  });

  it("offers the next night first", () => {
    expect(linkNights(["2027-01-05", "2027-01-19", null, "2027-01-12", "2027-01-05"], "2027-01-12")).toEqual([
      "2027-01-12",
      "2027-01-19",
      "2027-01-05",
    ]);
  });
});
