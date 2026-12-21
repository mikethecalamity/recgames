import { describe, expect, it } from "vitest";
import { splitSeasons } from "./season-archive";

const s = (n: number, archived: boolean) => ({
  n,
  archived_at: archived ? "2026-01-01" : null,
  starts_on: `2026-01-${String(n).padStart(2, "0")}`,
});

describe("splitSeasons", () => {
  const all = [s(1, false), s(2, true), s(3, true), s(4, true), s(5, true), s(6, true), s(7, true), s(8, false)];
  it("separates active from past, newest first", () => {
    const r = splitSeasons(all);
    expect(r.active.map((x) => x.n)).toEqual([8, 1]);
    expect(r.past.map((x) => x.n)).toEqual([7, 6, 5, 4, 3]);
    expect(r.pages).toBe(2);
  });
  it("pages past seasons five at a time and clamps the page", () => {
    expect(splitSeasons(all, 2).past.map((x) => x.n)).toEqual([2]);
    expect(splitSeasons(all, 9).page).toBe(2);
    expect(splitSeasons([], 3)).toMatchObject({ page: 1, pages: 1 });
  });
});
