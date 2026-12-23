import { describe, it } from "vitest";
import { checkSeason, SEASONS } from "./season-mix.testdata";

// Every kind of season, in three files so they run at the same time. 12 teams and up used to hang.
describe("every kind of season, part 2", { timeout: 60_000 }, () => {
  it.each(SEASONS.filter((_, i) => i % 3 === 1))("$name", checkSeason);
});
