import { expect, it } from "vitest";
import { parseSocials } from "./socials";

const one = (key: string, typed: string) => {
  const r = parseSocials((k) => (k === key ? typed : ""));
  return "error" in r ? "error" : r.values[key as "tiktok"];
};

it("takes a handle, with or without @, or the page's address", () => {
  for (const typed of ["sandbar.rec", " @sandbar.rec ", "https://www.instagram.com/sandbar.rec/?igsh=abc", "instagram.com/sandbar.rec"])
    expect(one("instagram", typed)).toBe("sandbar.rec");
  expect(one("tiktok", "https://www.tiktok.com/@sandbar?lang=en")).toBe("sandbar");
  expect(one("facebook", "https://m.facebook.com/groups/12345/")).toBe("groups/12345");
  expect(one("facebook", "https://www.facebook.com/profile.php?ref=x&id=100012")).toBe("profile.php?id=100012");
  expect(one("facebook", "fb.com/sandbar")).toBe("sandbar");
  expect(one("facebook", "en-gb.facebook.com/sandbar")).toBe("sandbar");
  expect(one("facebook", "https://www.facebook.com/p/Caf%C3%A9-Rec-100012/")).toBe("p/Caf%C3%A9-Rec-100012");
  expect(parseSocials(() => "")).toEqual({ values: { facebook: null, instagram: null, tiktok: null } });
});

it("refuses anything else", () => {
  expect(one("instagram", "https://evil.example/sandbar")).toBe("error");
  expect(one("instagram", "sandbar rec")).toBe("error");
  expect(one("tiktok", "https://vm.tiktok.com/ZM123/")).toBe("error");
  for (const bare of ["instagram.com", "www.instagram.com/"]) expect(one("instagram", bare)).toBe("error");
  for (const bad of ["facebook.com", "l.php?u=example.com", "a/..", "../x", "//evil.com", "a?next=b", "javascript:alert(1)"])
    expect(one("facebook", bad)).toBe("error");
});
