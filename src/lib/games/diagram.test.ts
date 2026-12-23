import { expect, it } from "vitest";
import { diagramGames, type DiagramRow } from "./diagram";

it("leaves out a second final that wasn't needed, and keeps the champion", () => {
  const row = (bracket_key: string, over: Partial<DiagramRow>) =>
    ({
      bracket_key,
      part: "final",
      bracket_round: 1,
      position: 1,
      status: "final",
      home_team_id: "otters",
      away_team_id: "herons",
      ...over,
    }) as DiagramRow;
  const draw = (winner: string) =>
    diagramGames(
      [
        row("g:F1", { winner_team_id: winner }),
        row("g:F2", {
          bracket_round: 2,
          status: "postponed",
          winner_team_id: null,
          if_necessary: true,
          home_source: { kind: "winner", match: "g:F1" },
        }),
      ],
      { team: (id) => id, source: () => "", when: () => null, court: () => null },
    );
  expect(draw("otters").map((g) => [g.key, g.home.champion])).toEqual([["g:F1", true]]);
  // Needed: drawn, and nobody has won the bracket yet
  expect(draw("herons").map((g) => [g.key, g.home.champion || g.away.champion])).toEqual([
    ["g:F1", false],
    ["g:F2", false],
  ]);
});
