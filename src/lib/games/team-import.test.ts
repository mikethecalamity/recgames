import { describe, expect, it } from "vitest";
import { normalizePhone, parseTeamCsv } from "./team-import";

describe("parseTeamCsv", () => {
  it("groups players into teams, each with its division", () => {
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
    expect(r.teams.map((t) => [t.name, t.players.length, t.division])).toEqual([
      ["Spike Lee-ves", 2, "Upper"],
      ["Net Results", 1, "Lower"],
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
      { line: 5, message: "Kill Shots is in A and in B. A team has one division." },
    ]);
    expect(r.warnings.map((w) => w.message)).toEqual(["Email and phone aren't read here. Add them on the Players page."]);
  });

  it("needs two divisions, unless the season has them already", () => {
    const one = parseTeamCsv("Team,Division\nDig Deep,A\nNet Results,a");
    expect(one.teams.map((t) => t.division)).toEqual([undefined, undefined]);
    expect(one.warnings.at(-1)!.message).toBe("Only one division (A) is named, so divisions stay off.");
    const added = parseTeamCsv("Team,Division\nDig Deep,A\nSet,\nAces,", ["set"]);
    expect(added.teams[0].division).toBe("A");
    expect(added.warnings.at(-1)!.message).toBe("No division for Aces. Pick one for it on the Teams page.");
    const some = parseTeamCsv("Team,Name,Division\nDig Deep,Ava Stone,\nDig Deep,Ben Okafor,North\nSet,,south\nKill Shots,,");
    expect(some.teams.map((t) => t.division)).toEqual(["North", "south", undefined]);
    expect(some.warnings.at(-1)!.message).toBe("No division for Kill Shots. Pick one for it on the Teams page.");
  });

  it("reads a sheet of just teams, and rows with only a team", () => {
    const teams = parseTeamCsv("Team,Division\nDig Deep,A\nNet Results,B");
    expect(teams.errors).toEqual([]);
    expect(teams.teams.map((t) => [t.name, t.players.length])).toEqual([
      ["Dig Deep", 0],
      ["Net Results", 0],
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
