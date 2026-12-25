import { describe, expect, it } from "vitest";
import { eventText, foldLine, toCalendar, type CalendarEvent } from "./calendar";
import { leagueLobsterCsv, scheduleCsv, type ExportGame } from "./schedule-export";
import { parseScheduleCsv } from "./schedule-import";
import { sportOf } from "./sports";
import { matchMinutes } from "./team-schedule";
import { zonedInstant } from "./links";

const game = (over: Partial<ExportGame>): ExportGame => ({
  date: "2027-01-05",
  time: "18:30",
  venue: "RP Court 1",
  court: "Court 1",
  bracket: null,
  home: "Sand Storm",
  away: "Net Gains",
  status: "scheduled",
  sets: [],
  winner: null,
  week: 1,
  ...over,
});

describe("scheduleCsv", () => {
  it("is read back exactly by the season import", () => {
    const games = [
      game({
        status: "final",
        sets: [
          { home: 25, away: 20 },
          { home: 18, away: 25 },
          { home: 15, away: 11 },
        ],
        winner: "home",
      }),
      game({ venue: "RP Court 2", court: "Court 2", home: "=Cmd", away: 'Dig, "It"', status: "forfeit", winner: "away" }),
      game({ date: "2027-01-12", time: "07:00", status: "cancelled" }),
      game({ date: "2027-01-12", time: "20:00", court: "", status: "postponed" }),
      game({ date: "2027-01-19" }),
      game({ date: "2027-03-02", bracket: "Finals", status: "final", winner: "away" }),
    ];
    const csv = scheduleCsv(games, "sets", 3);
    expect(csv).toContain("'=Cmd");
    const read = parseScheduleCsv(csv, sportOf("volleyball"));
    expect(read.errors).toEqual([]);
    expect(read.warnings).toEqual([]);
    const back = [...read.games, ...read.playoffs].map((g) => [
      g.date,
      g.time,
      g.venue,
      g.court,
      g.bracket,
      g.home,
      g.away,
      g.status,
      g.sets,
      g.forfeitWinner,
    ]);
    expect(back).toEqual(
      games.map((g) => [
        g.date,
        g.time,
        g.venue,
        "",
        g.bracket,
        g.home,
        g.away,
        g.status,
        g.bracket ? [{ home: 0, away: 1 }] : g.sets,
        g.status === "forfeit" ? g.winner : null,
      ]),
    );
  });

  it("round-trips a one-score sport, 0-0 included", () => {
    const csv = scheduleCsv([game({ status: "final", sets: [{ home: 0, away: 0 }] })], "score", 1);
    const read = parseScheduleCsv(csv, sportOf("soccer"));
    expect(read.errors).toEqual([]);
    expect(read.games[0]).toMatchObject({ status: "final", sets: [{ home: 0, away: 0 }] });
  });

  it("writes LeagueLobster's format", () => {
    const csv = leagueLobsterCsv([game({}), game({ bracket: "Finals" })], "BVLA");
    expect(csv).toBe("Date,Time,Venue,Home,Away,Week,Division\r\n01/05/2027,18:30:00,Court 1,Sand Storm,Net Gains,1,BVLA");
  });
});

describe("toCalendar", () => {
  const event: CalendarEvent = {
    uid: "a@recgames.app",
    start: zonedInstant("2027-01-05", "18:30", "America/New_York").toISOString(),
    minutes: 90,
    summary: "Sand Storm vs Net, Gains; 1\\2",
    location: "Riverside Park, 1 Main St\nGate 2",
    status: "CONFIRMED",
  };
  const ics = (...events: CalendarEvent[]) => toCalendar("Sand Storm", "America/New_York", events, new Date("2027-01-01T00:00:00Z"));

  it("writes UTC times on both sides of daylight saving, and escapes text", () => {
    const summer = { ...event, start: zonedInstant("2027-07-06", "18:30", "America/New_York").toISOString() };
    const out = ics(event, summer);
    expect(out).toContain("DTSTART:20270105T233000Z\r\nDTEND:20270106T010000Z");
    expect(out).toContain("DTSTART:20270706T223000Z");
    expect(out).toContain("SUMMARY:Sand Storm vs Net\\, Gains\\; 1\\\\2");
    expect(out).toContain("LOCATION:Riverside Park\\, 1 Main St\\nGate 2");
    expect(ics({ ...event, start: "2027-01-05" })).toContain("DTSTART;VALUE=DATE:20270105\r\nSUMMARY");
  });

  it("folds long lines at 75 bytes without splitting a character", () => {
    const line = `SUMMARY:${"é🏐".repeat(40)}`;
    const folded = foldLine(line);
    for (const part of folded.split("\r\n")) expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, "")).toBe(line);
  });
});

describe("matchMinutes", () => {
  it("uses the bracket's set length, then the gap between time slots, then an hour", () => {
    const slots = [{ starts_at: "18:30:00" }, { starts_at: "20:00:00" }];
    expect(matchMinutes(slots, [{ key: "finals", schedule: { minutesPerSet: 25 } }], "finals", 5)).toBe(125);
    expect(matchMinutes(slots, null, null, 3)).toBe(90);
    expect(matchMinutes([], null, null, 3)).toBe(60);
  });
});

it("titles a calendar event with the organization and what it is, and puts the teams in the notes", () => {
  const game = { id: "g", opponent: "Spike Lee", status: "scheduled", label: null, result: null, score: null, sets: "" };
  const text = (over: Partial<Parameters<typeof eventText>[3]>) => eventText("RPVL", "Tuesday", "Net Gains", { ...game, ...over });
  expect(text({})).toEqual({ summary: "RPVL Match", description: "Net Gains vs Spike Lee\nTuesday" });
  expect(text({ status: "cancelled" }).summary).toBe("Cancelled: RPVL Match");
  expect(text({ label: "Exhibition" }).summary).toBe("RPVL Exhibition");
  expect(
    text({ label: "Toilet Bowl · Semifinal 1", bracket: "Toilet Bowl", status: "final", result: "W", score: "2–1", sets: "25–20" }),
  ).toEqual({
    summary: "RPVL Toilet Bowl",
    description: "Net Gains vs Spike Lee\nTuesday\nToilet Bowl · Semifinal 1\nW 2–1 (25–20)",
  });
  // A night held for the team
  expect(text({ id: null, label: "Finals" }).summary).toBe("RPVL Finals");
  expect(text({ id: null, label: "Playoffs" })).toMatchObject({
    summary: "RPVL Playoffs",
    description: expect.stringContaining("Net Gains may play"),
  });
});
