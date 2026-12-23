import { describe, expect, it } from "vitest";
import { planSeason } from "./season-build";
import { drawnSeason, make, sound } from "./season-mix.testdata";

describe("seasons drawn at random", { timeout: 60_000 }, () => {
  // Some draws have no answer (too few courts for a round robin, say): the page says why instead
  const drawn = Array.from({ length: 30 }, (_, i) => drawnSeason(i)).filter((s) => !planSeason(s.setup, s.settings).problems.length);
  it("draws enough of them", () => expect(drawn.length).toBeGreaterThan(20));
  it.each(drawn)("$name", (s) => sound(s, make(s)));
});
