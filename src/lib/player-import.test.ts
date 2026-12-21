import { describe, expect, it } from "vitest";
import { parseCsv, toCsv } from "./csv";
import { dropRejected, exampleCsv, importChanges, playersCsv, readPlayersCsv, type CurrentPlayer } from "./player-import";
import type { CustomField } from "./types";

/** Existing players from slugs (names derived from the slug) */
const existing = (...slugs: string[]) =>
  slugs.map((slug) => {
    const [first, ...rest] = slug.split("-");
    return { slug, first_name: first, last_name: rest.join(" ") };
  });

const fields: CustomField[] = [
  { id: "f-skill", org_id: "o", name: "Skill level", type: "choice", options: ["Beginner", "Advanced"], sort_order: 1, sortable: false },
  { id: "f-height", org_id: "o", name: "Height", type: "number", options: [], sort_order: 2, sortable: false },
  { id: "f-notes", org_id: "o", name: "Notes", type: "text", options: [], sort_order: 3, sortable: false },
];

describe("csv", () => {
  it("handles quotes, commas, newlines, CRLF and Excel's BOM", () => {
    const text = '﻿name,notes\r\n"Smith, Jo","said ""hi""\nthen left"\r\n\r\nSam,ok';
    expect(parseCsv(text)).toEqual([
      ["name", "notes"],
      ["Smith, Jo", 'said "hi"\nthen left'],
      ["Sam", "ok"],
    ]);
  });

  it("reads tab-separated text pasted from a spreadsheet", () => {
    expect(parseCsv("first name\tlast name\tnotes\nJo\tPark\tsays hi, a lot\n")).toEqual([
      ["first name", "last name", "notes"],
      ["Jo", "Park", "says hi, a lot"],
    ]);
  });

  it("round-trips", () => {
    const rows = [
      ["a", 'b "c"', "d,e"],
      ["", "x\ny", "z"],
    ];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
});

describe("readPlayersCsv", () => {
  it("adds new players with generated slugs and matches existing ones by slug", () => {
    const csv = [
      "slug,First Name,last_name,Email,Phone,skill level,HEIGHT,Notes",
      ",Mike,Smith,mike@x.com,555-0001,advanced,72,",
      ",Mike,Smith,,,,,",
      "jen-lee,,,,555-0002,Beginner,,setter",
    ].join("\n");
    const { players, errors, warnings } = readPlayersCsv(csv, fields, existing("mike-smith", "jen-lee"));
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
    expect(players.map((p) => [p.slug, p.isNew])).toEqual([
      ["mike-smith-2", true],
      ["mike-smith-3", true],
      ["jen-lee", false],
    ]);
    expect(players[0].field_values).toEqual({ "f-skill": "Advanced", "f-height": 72 });
    // Blank cells don't overwrite: Jen's update only carries the filled-in columns
    expect(players[2]).toMatchObject({ phone: "555-0002", field_values: { "f-skill": "Beginner", "f-notes": "setter" } });
    expect(players[2].first_name).toBeUndefined();
  });

  it("reports bad values with line numbers", () => {
    const csv = "first name,skill level,height,email\nAl,Expert,tall,not-an-email\n,Advanced,,";
    const { errors } = readPlayersCsv(csv, fields, []);
    expect(errors).toEqual([
      'Line 2: Skill level must be one of Beginner, Advanced; got "Expert".',
      'Line 2: Height should be a number, got "tall".',
      'Line 2: "not-an-email" doesn\'t look like an email address.',
      "Line 3: needs a first name or a slug.",
    ]);
  });

  it("warns about unknown columns and catches duplicate slugs", () => {
    const csv = "slug,first name,shoe size\nbo,Bo,12\nbo,Bo,13";
    const { warnings, errors } = readPlayersCsv(csv, fields, []);
    expect(warnings).toEqual(['Column "shoe size" doesn\'t match a player field, so it was skipped.']);
    expect(errors).toEqual(['Line 3: "bo" appears more than once in the file.']);
  });

  it("can't add an unknown slug without a name", () => {
    const { errors } = readPlayersCsv("slug,phone\nghost,555", fields, []);
    expect(errors[0]).toMatch(/no player has the slug "ghost"/);
  });

  it("needs a header with a name or slug", () => {
    expect(readPlayersCsv("email\na@b.co", fields, []).errors[0]).toMatch(/first name/);
    expect(readPlayersCsv("first name", fields, []).errors[0]).toMatch(/no player rows/);
  });
});

describe("example and export files import cleanly", () => {
  it("example CSV", () => {
    const result = readPlayersCsv(exampleCsv(fields), fields, []);
    expect(result.errors).toEqual([]);
    expect(result.players).toHaveLength(2);
  });

  it("export → import is a no-op update", () => {
    const csv = playersCsv(
      [
        {
          slug: "jo",
          first_name: "Jo",
          last_name: "Park",
          email: "jo@x.com",
          phone: null,
          field_values: { "f-height": 70, "f-notes": "a, b" },
        },
      ],
      fields,
    );
    const { players, errors } = readPlayersCsv(csv, fields, existing("jo"));
    expect(errors).toEqual([]);
    expect(players[0]).toMatchObject({ slug: "jo", isNew: false, first_name: "Jo", field_values: { "f-height": 70, "f-notes": "a, b" } });
  });
});

describe("possible duplicates", () => {
  const roster = [{ slug: "caitlin-jones", first_name: "Caitlin", last_name: "Jones" }];

  it("flags new rows that look like existing players", () => {
    const { players } = readPlayersCsv("first name,last name\nCait,Jones\nBo,Diaz", fields, roster);
    expect(players[0].possibleMatches.map((m) => m.slug)).toEqual(["caitlin-jones"]);
    expect(players[1].possibleMatches).toEqual([]);
  });

  it("'same person' turns the row into an update of that player and keeps their name", () => {
    const { players, errors } = readPlayersCsv("first name,last name,height\nCait,Jones,68", fields, roster, { 2: "caitlin-jones" });
    expect(errors).toEqual([]);
    expect(players[0]).toMatchObject({ slug: "caitlin-jones", isNew: false, field_values: { "f-height": 68 }, possibleMatches: [] });
    expect(players[0].first_name).toBeUndefined();
  });

  it("'same person, rename' updates their name to the file's spelling", () => {
    const { players } = readPlayersCsv("first name,last name\nCait,Jones", fields, roster, { 2: "rename:caitlin-jones" });
    expect(players[0]).toMatchObject({ slug: "caitlin-jones", isNew: false, first_name: "Cait", last_name: "Jones" });
  });

  it("'new person' keeps it new and stops asking", () => {
    const { players } = readPlayersCsv("first name,last name\nCait,Jones", fields, roster, { 2: "" });
    expect(players[0]).toMatchObject({ slug: "cait-jones", isNew: true, possibleMatches: [] });
  });

  it("two rows can't both be the same existing player", () => {
    const { errors } = readPlayersCsv("first name,last name\nCait,Jones\nCaity,Jones", fields, roster, {
      2: "caitlin-jones",
      3: "caitlin-jones",
    });
    expect(errors).toEqual(["Line 3: another row is already updating caitlin-jones."]);
  });
});

describe("importChanges", () => {
  const current: CurrentPlayer[] = [
    {
      slug: "jen-lee",
      first_name: "Jen",
      last_name: "Lee",
      email: "jen@old.com",
      phone: "(555) 010-0102",
      field_values: { "f-height": 66 },
    },
    { slug: "bo-diaz", first_name: "Bo", last_name: "Diaz", email: "bo@x.com", phone: null, field_values: {} },
  ];

  it("lists only values that differ, as before → after", () => {
    const csv = "slug,first name,email,phone,height\njen-lee,Jen,jen@new.com,555-010-0199,66\nbo-diaz,,BO@x.com,555-0101,";
    const { players } = readPlayersCsv(csv, fields, current);
    expect(importChanges(players, current, fields)).toEqual([
      {
        slug: "jen-lee",
        name: "Jen Lee",
        changes: [
          { key: "email", label: "Email", before: "jen@old.com", after: "jen@new.com" },
          { key: "phone", label: "Phone", before: "(555) 010-0102", after: "555-010-0199" },
        ],
      },
      // Bo: email differs only by case (same), phone is new (blank before)
      { slug: "bo-diaz", name: "Bo Diaz", changes: [{ key: "phone", label: "Phone", before: "", after: "555-0101" }] },
    ]);
  });

  it("shows just the email when only the email differs", () => {
    const { players } = readPlayersCsv("slug,first name,last name,email,phone\njen-lee,Jen,Lee,jen@new.com,555 010 0102", fields, current);
    expect(importChanges(players, current, fields)).toEqual([
      { slug: "jen-lee", name: "Jen Lee", changes: [{ key: "email", label: "Email", before: "jen@old.com", after: "jen@new.com" }] },
    ]);
  });

  it("a confirmed nickname match keeps the name unless renaming", () => {
    const roster: CurrentPlayer[] = [
      { slug: "jen-lee", first_name: "Jennifer", last_name: "Lee", email: null, phone: null, field_values: {} },
    ];
    const csv = "first name,last name,phone\nJen,Lee,555-0101";
    const keep = readPlayersCsv(csv, fields, roster, { 2: "jen-lee" }).players;
    expect(importChanges(keep, roster, fields)[0].changes.map((c) => c.label)).toEqual(["Phone"]);
    const rename = readPlayersCsv(csv, fields, roster, { 2: "rename:jen-lee" }).players;
    expect(importChanges(rename, roster, fields)[0].changes).toEqual([
      { key: "first_name", label: "First name", before: "Jennifer", after: "Jen" },
      { key: "phone", label: "Phone", before: "", after: "555-0101" },
    ]);
  });

  it("skips players with nothing different, and formatting-only phone changes", () => {
    const csv = "slug,phone,height\njen-lee,555.010.0102,66";
    const { players } = readPlayersCsv(csv, fields, current);
    expect(importChanges(players, current, fields)).toEqual([]);
  });
});

describe("dropRejected", () => {
  it("skips only the unticked changes", () => {
    const current: CurrentPlayer[] = [
      { slug: "jen-lee", first_name: "Jen", last_name: "Lee", email: "jen@old.com", phone: "555-0102", field_values: { "f-height": 66 } },
    ];
    const { players } = readPlayersCsv("slug,email,phone,height\njen-lee,jen@new.com,555-0199,67\n", fields, current);
    const kept = dropRejected(players, { "jen-lee": ["email", "field:f-height"] });
    expect(importChanges(kept, current, fields).flatMap((p) => p.changes.map((c) => c.key))).toEqual(["phone"]);
    // the original list is untouched
    expect(players[0].email).toBe("jen@new.com");
  });
});
