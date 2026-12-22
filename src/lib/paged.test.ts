import { describe, expect, it } from "vitest";
import { chunks, everyRow } from "./paged";

describe("paged reads", () => {
  it("reads past 1,000 rows and splits long id lists", async () => {
    const all = Array.from({ length: 2300 }, (_, i) => i);
    expect(await everyRow(async (a, b) => ({ data: all.slice(a, b + 1), error: null }))).toEqual(all);
    expect(chunks(all).map((c) => c.length)).toEqual([...Array(11).fill(200), 100]);
    await expect(everyRow(async () => ({ data: null, error: { message: "down" } }))).rejects.toThrow("down");
  });
});
