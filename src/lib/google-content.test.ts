import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchDoc, fetchSheet, fillGoogle } from "./google-content";

vi.mock("next/cache", () => ({ unstable_cache: (f: unknown) => f }));
afterEach(() => vi.unstubAllGlobals());

const URL_ = "https://docs.google.com/spreadsheets/d/e/ID/pub?gid=0&single=true&output=csv";
const csv = (body: string, type = "text/csv") => new Response(body, { headers: { "content-type": type } });
const to = (location: string) => new Response(null, { status: 307, headers: { location } });
function google(...answers: Response[]) {
  const fetch = vi.fn(async (url: URL, init: RequestInit) => (void [url, init], answers.shift()!));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

describe("fetchSheet", () => {
  it("follows Google's own redirects", async () => {
    const fetch = google(to("https://doc-0c-sheets.googleusercontent.com/pub/x"), csv("A\né\n"));
    expect(await fetchSheet(URL_)).toBe("A\né\n");
    expect(fetch.mock.calls[0][1]).toMatchObject({ redirect: "manual" });
  });
  it("refuses any other address or redirect", async () => {
    const fetch = google(to("https://x.example/a"), to("http://docs.google.com/a"), to("https://googleusercontent.com.x.example/a"));
    for (let i = 0; i < 3; i++) await expect(fetchSheet(URL_)).rejects.toThrow("Redirected away");
    expect(fetch).toHaveBeenCalledTimes(3);
    await expect(fetchSheet("https://x.example/a.csv")).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(3);
  });
  it("knows a sheet that isn't published from Google being down", async () => {
    google(
      new Response("", { status: 404 }),
      to("https://accounts.google.com/x"),
      new Response("", { status: 500 }),
      csv("<html>", "text/html"),
    );
    expect(await fetchSheet(URL_)).toBeNull();
    expect(await fetchSheet(URL_)).toBeNull();
    await expect(fetchSheet(URL_)).rejects.toThrow("500");
    await expect(fetchSheet(URL_)).rejects.toThrow("Not text/csv");
  });
  it("stops at 1 MB", async () => {
    google(csv("x".repeat(1_000_001)));
    await expect(fetchSheet(URL_)).rejects.toThrow("too big");
  });
});

describe("fetchDoc", () => {
  const DOC = "https://docs.google.com/document/d/e/ID/pub?embedded=true";
  const html = '<div class="c1 doc-content"><h1 class="c2"><span>Rules</span></h1></div>';
  it("reads a published Doc and refuses anything else", async () => {
    google(
      csv(html, "text/html; charset=utf-8"),
      new Response("", { status: 404 }),
      to("https://x.example/a"),
      csv("<p>Sorry</p>", "text/html"),
    );
    expect(await fetchDoc(DOC)).toEqual([{ tag: "h2", html: "<h2>Rules</h2>" }]);
    expect(await fetchDoc(DOC)).toBeNull();
    await expect(fetchDoc(DOC)).rejects.toThrow("Redirected away");
    await expect(fetchDoc(DOC)).rejects.toThrow("Not a Google Doc");
    await expect(fetchDoc("https://x.example/document/d/ID/pub")).rejects.toThrow();
  });
  it("fills in Docs and Sheets on one page", async () => {
    google(csv(html, "text/html"), csv("A\n1\n"));
    const { source } = await fillGoogle(
      `<div data-doc="https://docs.google.com/document/d/e/ID/pub"></div><template data-sheet="${URL_}"><p>{{A}}</p></template>`,
    );
    expect(source).toContain("<h2>Rules</h2></div><p>1</p>");
  });
});
