import { expect, it } from "vitest";
import { splitSeasons } from "./season-archive";

const s = (n: number, archived: boolean) => ({
  n,
  archived_at: archived ? "2026-01-01" : null,
  starts_on: `2026-01-${String(n).padStart(2, "0")}`,
});

it("separates active seasons from past ones, newest first", () => {
  const r = splitSeasons([s(1, false), s(2, true), s(3, true), s(7, true), s(8, false)]);
  expect(r.active.map((x) => x.n)).toEqual([8, 1]);
  expect(r.past.map((x) => x.n)).toEqual([7, 3, 2]);
});
