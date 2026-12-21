import { describe, expect, it } from "vitest";
import { guessPlayer, nameFromFile } from "./photo-names";

const players = [
  { slug: "brianna-rivers", first_name: "Brianna", last_name: "Rivers" },
  { slug: "michael-smith", first_name: "Michael", last_name: "Smith" },
  { slug: "tyler-brooks", first_name: "Tyler", last_name: "Brooks" },
  { slug: "tyler-jones", first_name: "Tyler", last_name: "Jones" },
  { slug: "ann-lee", first_name: "Ann", last_name: "Lee" },
];
const guess = (f: string) => guessPlayer(f, players)?.slug;

describe("photo file names", () => {
  it("cleans up file names", () => {
    expect(nameFromFile("photos/brianna_rivers (2).JPG")).toBe("brianna rivers");
    expect(nameFromFile("BriannaRivers.png")).toBe("Brianna Rivers");
  });
  it("matches first last, last first and nicknames", () => {
    expect(guess("Brianna Rivers.jpg")).toBe("brianna-rivers");
    expect(guess("rivers_brianna.jpeg")).toBe("brianna-rivers");
    expect(guess("Smith, Mike.jpg")).toBe("michael-smith");
    expect(guess("mike-smith.heic")).toBe("michael-smith");
    expect(guess("ann.jpg")).toBe("ann-lee");
  });
  it("doesn't guess when it isn't clear", () => {
    expect(guess("tyler.jpg")).toBeUndefined();
    expect(guess("IMG_2041.jpg")).toBeUndefined();
  });
});
