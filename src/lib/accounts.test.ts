import { describe, expect, it } from "vitest";
import { cleanEmail, deleteBlocker, isUuid, leaguePlace, orgPlace, soleOwnerOf, typedNameMatches } from "./accounts";

const opts = {
  me: "me",
  siteAdminEmails: new Set(["boss@x.com"]),
  owners: new Map([
    ["L1", ["a"]],
    ["L2", ["a", "b"]],
  ]),
  places: new Map([
    ["L1", leaguePlace({ name: "Tuesday", slug: "tuesday", org: { slug: "sandbar" } })],
    ["L2", orgPlace({ name: "Test", slug: "test" })],
  ]),
};

describe("deleting accounts", () => {
  it("blocks the only owner, and links the page that fixes it", () => {
    const blocked = deleteBlocker({ id: "a", email: "a@x.com" }, opts);
    expect(blocked?.text).toMatch(/Only owner of Tuesday \(league\)\./);
    expect(blocked?.fix.map((f) => f.href)).toEqual(["/sandbar/admin/leagues/tuesday/admins"]);
    expect(orgPlace({ name: "Test", slug: "test" }).href).toBe("/test/admin/admins");
  });
  it("allows a co-owner or a non-owner", () => {
    expect(deleteBlocker({ id: "b", email: "b@x.com" }, opts)).toBeNull();
    expect(deleteBlocker({ id: "c", email: "c@x.com" }, opts)).toBeNull();
  });
  it("blocks yourself and site admins", () => {
    expect(deleteBlocker({ id: "me", email: "me@x.com" }, opts)?.text).toMatch(/your own/);
    expect(deleteBlocker({ id: "z", email: "Boss@x.com" }, opts)?.text).toMatch(/site admin/);
  });
});

describe("deleting your own account", () => {
  it("finds leagues where you're the only owner", () => {
    const owners = [
      { league_id: "a", user_id: "me" },
      { league_id: "b", user_id: "me" },
      { league_id: "b", user_id: "you" },
      { league_id: "c", user_id: "you" },
    ];
    expect(soleOwnerOf("me", owners)).toEqual(["a"]);
    expect(soleOwnerOf("you", owners)).toEqual(["c"]);
  });
  it("needs the name typed exactly", () => {
    expect(typedNameMatches(" Jamie Quillfeather ", "Jamie Quillfeather")).toBe(true);
    expect(typedNameMatches("jamie quillfeather", "Jamie Quillfeather")).toBe(false);
    expect(typedNameMatches("", "")).toBe(false);
  });
});

describe("isUuid and cleanEmail", () => {
  it("accepts ids and emails, rejects junk", () => {
    expect(isUuid("10000000-0000-0000-0000-000000000001")).toBe(true);
    expect(isUuid("1; drop table")).toBe(false);
    expect(isUuid(5)).toBe(false);
    expect(cleanEmail("  Ava@Example.com ")).toBe("ava@example.com");
    expect(cleanEmail("nope")).toBeNull();
  });
});
