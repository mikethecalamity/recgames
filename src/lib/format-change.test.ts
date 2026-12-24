import { expect, it } from "vitest";
import { formatChange, type Format } from "./format-change";

const f = (sets_per_match: number, set_format: Format["set_format"] = "fixed"): Format => ({ set_format, sets_per_match });
const scored = (...sets: number[]) => sets.map((n) => ({ format: "fixed" as const, sets: n }));

it("just changes when nothing is scored, or nothing changes", () => {
  expect(formatChange([], f(3), f(5), "set")).toBeNull();
  expect(formatChange(scored(5), f(3), f(3), "set")).toBeNull();
});

it("asks before going up with games already played", () => {
  const r = formatChange(scored(3, 3), f(3), f(5), "set");
  expect(r?.confirm).toEqual({
    text: "2 games have already been scored as 3 sets. Scored games stay as they are, and games without a score change to 5 sets. Change it?",
    value: "fixed-5",
  });
  expect(formatChange(scored(3), f(3), f(3, "best_of"), "set")?.confirm?.text).toContain("change to best of 3");
});

it("won't go below what a game was scored with", () => {
  expect(formatChange(scored(5), f(5), f(3), "set")).toEqual({
    error: "Games already have scores with 5 sets, so this can't go down to 3.",
    undo: true,
  });
  // Scored at 3, then raised to 5: back to 3 is fine
  expect(formatChange(scored(3), f(5), f(3), "set")).toBeNull();
});
