import { describe, expect, it } from "vitest";
import { normalizePhone, parseTeamCsv } from "./team-import";

describe("parseTeamCsv", () => {
  it("groups players into teams", () => {
    const r = parseTeamCsv(
      [
        "Team,First name,Last name,Captain,Division",
        "Spike Lee-ves,Ava,Stone,yes,Upper",
        "Spike Lee-ves,Ben,Okafor,,Upper",
        "Net Results,Cal,Rivers,x,Lower",
      ].join("\n"),
    );
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.teams.map((t) => [t.name, t.division, t.players.length])).toEqual([
      ["Spike Lee-ves", "Upper", 2],
      ["Net Results", "Lower", 1],
    ]);
    expect(r.teams[0].players[0]).toMatchObject({
      firstName: "Ava",
      captain: true,
      line: 2,
    });
    expect(r.teams[0].players[1]).toMatchObject({ firstName: "Ben", captain: false });
  });

  it("reads a Name column, pasted cells, and any letter case in team names", () => {
    const r = parseTeamCsv("team\tname\nDig Deep\tDee Moss\ndig deep\tEli Park Jr\n");
    expect(r.teams).toHaveLength(1);
    expect(r.teams[0].players.map((p) => [p.firstName, p.lastName])).toEqual([
      ["Dee", "Moss"],
      ["Eli", "Park Jr"],
    ]);
  });

  it("explains what's missing or odd", () => {
    expect(parseTeamCsv("First name\nAva").errors).toEqual([{ line: 1, message: "Add a Team column." }]);
    const r = parseTeamCsv(
      [
        "Team,First name,Last name,Email,Captain,Division",
        ",Ava,,,,",
        "Kill Shots,,Moss,,,",
        "Kill Shots,Gus,,gus@example.com,y,A",
        "Kill Shots,Gus,,,y,B",
      ].join("\n"),
    );
    expect(r.errors).toEqual([
      { line: 2, message: "Missing a team name." },
      { line: 3, message: "Missing the player's first name." },
      { line: 5, message: "Kill Shots is listed in two divisions (A and B)." },
    ]);
    expect(r.warnings.map((w) => w.message)).toEqual([
      "Email and phone aren't read here. Add them on the Players page.",
      "Gus is also on line 4. Same person?",
      "Kill Shots has 2 captains.",
    ]);
  });

  it("reads a sheet of just teams, and rows with only a team", () => {
    const teams = parseTeamCsv("Team,Division\nDig Deep,A\nNet Results,B");
    expect(teams.errors).toEqual([]);
    expect(teams.teams.map((t) => [t.name, t.division, t.players.length])).toEqual([
      ["Dig Deep", "A", 0],
      ["Net Results", "B", 0],
    ]);
    expect(teams.warnings).toHaveLength(1);
    expect(parseTeamCsv("Team,Name\nDig Deep,\nDig Deep,Dee Moss").teams[0].players).toHaveLength(1);
  });

  it("normalizes US phone numbers", () => {
    expect(normalizePhone("+1 (555) 010-0199")).toBe("5550100199");
    expect(normalizePhone("555.010.0199")).toBe("5550100199");
    expect(normalizePhone("010-0199")).toBeNull();
  });
});
