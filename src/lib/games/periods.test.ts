import { expect, it } from "vitest";
import { periodLabels, periodScores } from "./periods";

it("shows periods only while they add up to the final score", () => {
  const raw = [
    [2, 0],
    [1, 3],
  ];
  expect(periodScores(raw, { home: 3, away: 3 })).toEqual([
    { home: 2, away: 0 },
    { home: 1, away: 3 },
  ]);
  expect(periodScores(raw, { home: 4, away: 3 })).toBeNull();
  expect(periodScores(null, { home: 0, away: 0 })).toBeNull();
  expect(periodScores(raw, undefined)).toBeNull();
});

it("names overtime, but innings just go on", () => {
  expect(periodLabels({ word: "Quarter", count: 4 }, 6)).toEqual(["1", "2", "3", "4", "OT", "2OT"]);
  expect(periodLabels({ word: "Inning", count: 2 }, 3)).toEqual(["1", "2", "3"]);
});
