import { existsSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";
import { SECTIONS, SHOTS } from "./admin-guide";

const DIR = "public/help/admin";

it("shows every picture once, in light and dark, and keeps none it doesn't show", () => {
  const shown = SECTIONS.flatMap((s) =>
    s.blocks.flatMap((b) => (typeof b === "object" && "shots" in b ? b.shots.map(([name]) => name) : [])),
  );
  expect([...shown].sort()).toEqual(Object.keys(SHOTS).sort());
  for (const name of shown)
    for (const theme of ["light", "dark"]) expect(existsSync(`${DIR}/${name}-${theme}.webp`), `${name}-${theme}`).toBe(true);
  expect(readdirSync(DIR).length).toBe(shown.length * 2);
});
it("gives every section its own address", () => {
  expect(new Set(SECTIONS.map((s) => s.id)).size).toBe(SECTIONS.length);
});
