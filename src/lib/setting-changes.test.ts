import { describe, expect, it } from "vitest";
import { diffSettings, mergeChanges, monthLabel } from "./setting-changes";

describe("setting changes", () => {
  it("lists what changed", () => {
    expect(diffSettings({ "Draft order": "Random", Rounds: "8" }, { "Draft order": "Fixed", Rounds: "8" })).toEqual([
      { label: "Draft order", from: "Random", to: "Fixed" },
    ]);
  });
  it("merges autosaves, keeping the first before and the latest after", () => {
    const a = [{ label: "Rounds", from: "8", to: "9" }];
    expect(mergeChanges(a, [{ label: "Rounds", from: "9", to: "10" }])).toEqual([{ label: "Rounds", from: "8", to: "10" }]);
    expect(mergeChanges(a, [{ label: "Rounds", from: "9", to: "8" }])).toEqual([]);
    expect(mergeChanges(a, [{ label: "Teams", from: "6", to: "8" }])).toHaveLength(2);
  });
  it("formats months", () => {
    expect(monthLabel("2027-03-01")).toBe("Mar 2027");
    expect(monthLabel(null)).toBe("None");
  });
});
