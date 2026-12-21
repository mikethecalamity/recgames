import { describe, expect, it } from "vitest";
import { editDistance, findDuplicatePairs, findNameMatches, type NamedPlayer, findPlayerMatches } from "./name-match";

const roster: NamedPlayer[] = [
  { slug: "caitlin-jones", first_name: "Caitlin", last_name: "Jones" },
  { slug: "michael-smith", first_name: "Michael", last_name: "Smith" },
  { slug: "elizabeth-park", first_name: "Elizabeth", last_name: "Park" },
  { slug: "jo-kim", first_name: "Jo", last_name: "Kim" },
  { slug: "sam-ortiz", first_name: "Sam", last_name: "Ortiz" },
  { slug: "jose-garcia", first_name: "José", last_name: "García" },
  { slug: "cher", first_name: "Cher", last_name: "" },
];

const match = (first: string, last: string) => findNameMatches(first, last, roster).map((m) => [m.slug, m.reason]);

describe("findNameMatches", () => {
  it("catches shortened first names", () => {
    expect(match("Cait", "Jones")).toEqual([["caitlin-jones", "short for"]]);
  });

  it("catches nicknames in both directions", () => {
    expect(match("Mike", "Smith")).toEqual([["michael-smith", "nickname"]]);
    expect(match("Liz", "Park")).toEqual([["elizabeth-park", "nickname"]]);
  });

  it("catches typos in first and last names", () => {
    expect(match("Caitlyn", "Jones")).toEqual([["caitlin-jones", "similar spelling"]]);
    expect(match("Caitlin", "Jonse")).toEqual([["caitlin-jones", "similar spelling"]]);
  });

  it("ignores accents and case", () => {
    expect(match("jose", "GARCIA")).toEqual([["jose-garcia", "same name"]]);
  });

  it("doesn't match different people", () => {
    expect(match("Caitlin", "Brown")).toEqual([]);
    expect(match("Mark", "Smith")).toEqual([]);
    expect(match("Joe", "Kim")).toEqual([]); // short names need an exact match
    expect(match("Brianna", "Ortega")).toEqual([]);
  });

  it("handles missing last names", () => {
    expect(match("Cher", "")).toEqual([["cher", "same name"]]);
    expect(match("Caitlin", "")).toEqual([["caitlin-jones", "same name"]]);
    expect(match("Cait", "")).toEqual([]);
  });

  it("puts the best match first", () => {
    const two = [...roster, { slug: "cait-jones", first_name: "Cait", last_name: "Jones" }];
    expect(findNameMatches("Cait", "Jones", two).map((m) => m.slug)).toEqual(["cait-jones", "caitlin-jones"]);
  });
});

describe("editDistance", () => {
  it("counts insertions, deletions and substitutions", () => {
    expect(editDistance("caitlin", "caitlyn")).toBe(1);
    expect(editDistance("kitten", "sitting")).toBe(3);
    expect(editDistance("", "abc")).toBe(3);
    expect(editDistance("jonse", "jones")).toBe(1);
  });
});

describe("findDuplicatePairs", () => {
  it("finds each likely pair once", () => {
    const players = [
      { slug: "michael-smith", first_name: "Michael", last_name: "Smith" },
      { slug: "mike-smith", first_name: "Mike", last_name: "Smith" },
      { slug: "bria-rivers", first_name: "Bria", last_name: "Rivers" },
      { slug: "brianna-rivers", first_name: "Brianna", last_name: "Rivers" },
      { slug: "ann-lee", first_name: "Ann", last_name: "Lee" },
    ];
    const pairs = findDuplicatePairs(players).map((p) => [p.a.slug, p.b.slug, p.reason]);
    expect(pairs).toEqual([
      ["michael-smith", "mike-smith", "nickname"],
      ["bria-rivers", "brianna-rivers", "short for"],
    ]);
  });
});

describe("findPlayerMatches", () => {
  const existing = [
    { slug: "jamie-ortiz", first_name: "Jamie", last_name: "Ortiz", email: "mike@x.com", phone: "(555) 123-4567" },
    { slug: "michael-smith", first_name: "Michael", last_name: "Smith", email: null, phone: null },
  ];
  it("puts an email or phone match first, whatever the name", () => {
    expect(findPlayerMatches("Mikey", "W", "MIKE@x.com", null, existing)[0]).toMatchObject({ slug: "jamie-ortiz", reason: "same email" });
    expect(findPlayerMatches("Zed", "Q", null, "+1 555 123 4567", existing)[0]).toMatchObject({
      slug: "jamie-ortiz",
      reason: "same phone",
    });
  });
  it("still finds name matches, once each", () => {
    const m = findPlayerMatches("Mike", "Smith", "mike@x.com", null, existing);
    expect(m.map((x) => x.slug)).toEqual(["jamie-ortiz", "michael-smith"]);
  });
});
