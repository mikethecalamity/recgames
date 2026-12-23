import { expect, it } from "vitest";
import { captainNames } from "./captain-names";

const p = (team_id: string, first_name: string, last_name: string, is_captain = true) => ({ team_id, first_name, last_name, is_captain });

it("shows first names, with a last initial only when two captains share one", () => {
  const names = captainNames([
    p("a", "Robin", "Moss"),
    p("b", "robin ", "L."), // the public sees "L.", an admin the whole last name
    p("c", "Kit", "Reed"),
    p("c", "Bo", "Lark"),
    p("c", "Robin", "Shaw", false),
    p("d", "Sky", "", false),
  ]);
  expect([...names]).toEqual([
    ["a", "Robin M."],
    ["b", "robin L."],
    ["c", "Bo, Kit"],
  ]);
});
