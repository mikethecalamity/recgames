import { describe, expect, it } from "vitest";
import { contactsFor, effectivePrivacy, parsePrivacy, shortName, type ContactViewer, type PrivacyColumns } from "./privacy";

const set = <T>(values: T[]) => [null, ...values];

describe("effectivePrivacy", () => {
  it("takes the league's value, else the organization's, else the default, for every combination", () => {
    for (const [key, out, fallback, values] of [
      ["captains_see_contact", "captainsSee", "both", ["phone", "email", "both"]],
      ["captains_see_all_contacts", "seeAll", false, [true, false]],
      ["public_last_names", "publicLastNames", false, [true, false]],
    ] as const) {
      for (const org of set<string | boolean>([...values]))
        for (const league of set<string | boolean>([...values]))
          for (const multiple_leagues of [true, false]) {
            const got = effectivePrivacy({ multiple_leagues, [key]: org } as PrivacyColumns, { [key]: league } as PrivacyColumns);
            expect(got[out], `${key} ${org} ${league} ${multiple_leagues}`).toBe((multiple_leagues ? league : null) ?? org ?? fallback);
          }
    }
  });
});

const roster = [
  { playerId: "cap", teamId: "A", teamName: "Aces", name: "Cap A", isCaptain: true },
  { playerId: "mate", teamId: "A", teamName: "Aces", name: "Mate A", isCaptain: false },
  { playerId: "capB", teamId: "B", teamName: "Bees", name: "Cap B", isCaptain: true },
  { playerId: "benB", teamId: "B", teamName: "Bees", name: "Ben B", isCaptain: false },
];
const contacts = roster.map((p) => ({ player_id: p.playerId, phone: "555", email: "x@example.com" }));
const captain: ContactViewer = { role: "captain", playerId: "cap", teamId: "A" };

describe("contactsFor", () => {
  const ids = (viewer: ContactViewer, seeAll: boolean) =>
    contactsFor(viewer, { captainsSee: "both", seeAll, publicLastNames: false }, roster, contacts).map((p) => p.playerId);

  it("shows a captain their team then the other captains, or everyone", () => {
    expect(ids(captain, false)).toEqual(["mate", "capB"]);
    expect(ids(captain, true)).toEqual(["mate", "capB", "benB"]);
    expect(ids({ role: "captain", playerId: "capB", teamId: "B" }, false)).toEqual(["benB", "cap"]);
  });
  it("shows players and refs nobody", () => {
    expect(ids({ role: "player", playerId: "mate", teamId: "A" }, true)).toEqual([]);
    expect(ids({ role: "ref", playerId: null, teamId: null }, true)).toEqual([]);
  });
  it("sends only the allowed fields, and admins everything", () => {
    for (const captainsSee of ["phone", "email", "both"] as const) {
      const p = { captainsSee, seeAll: true, publicLastNames: false };
      const [one] = contactsFor(captain, p, roster, contacts);
      expect([!!one.phone, !!one.email]).toEqual([captainsSee !== "email", captainsSee !== "phone"]);
      const admin = contactsFor({ role: "admin", playerId: null, teamId: null }, p, roster, contacts);
      expect(admin).toHaveLength(4);
      expect(admin.every((c) => c.phone && c.email)).toBe(true);
    }
  });
});

describe("parsePrivacy and shortName", () => {
  const form = (o: Record<string, string>) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(o)) fd.set(k, v);
    return fd;
  };
  it("reads both forms and refuses anything else", () => {
    expect(parsePrivacy(form({ captains_see_contact: "phone", captains_see_all_contacts: "team" }), "org")).toEqual({
      captains_see_contact: "phone",
      captains_see_all_contacts: false,
      public_last_names: false,
    });
    const own = { captains_see_contact: "both", captains_see_all_contacts: "all", public_last_names: "on" };
    expect(parsePrivacy(form({ ...own, own: "1" }), "league")).toEqual({
      captains_see_contact: "both",
      captains_see_all_contacts: true,
      public_last_names: true,
    });
    // Following the organization
    expect(parsePrivacy(form({}), "league")).toEqual({
      captains_see_contact: null,
      captains_see_all_contacts: null,
      public_last_names: null,
    });
    expect(parsePrivacy(form({ captains_see_contact: "toString", captains_see_all_contacts: "team" }), "org")).toBeNull();
    expect(parsePrivacy(form({}), "org")).toBeNull();
  });
  it("shortens a last name to its initial", () => {
    expect(shortName("Robin", "sandoval")).toBe("Robin S.");
    expect(shortName("Sky", "  ")).toBe("Sky");
  });
});
