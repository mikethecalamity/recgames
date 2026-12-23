import { updateTag } from "next/cache";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchDoc, fetchSheet, fillGoogle, refreshGoogle } from "./google-content";

vi.mock("next/cache", () => ({ unstable_cache: (f: unknown) => f, updateTag: vi.fn() }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.mocked(updateTag).mockClear();
});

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

describe("refreshGoogle", () => {
  const page = `<template data-sheet="${URL_}"><p>{{A}}</p></template>`;
  // Time passes between reading the kept copy and refreshing it
  const later = (ms: number, ...answers: Response[]) => {
    let at = 0;
    const fetch = google(...answers);
    vi.spyOn(Date, "now").mockImplementation(() => (fetch.mock.calls.length ? (at ||= 1) && at++ * ms : 0));
    return fetch;
  };
  afterEach(() => vi.restoreAllMocks());

  it("asks Google again, then lets go of the kept copy", async () => {
    const fetch = later(30_000, csv("A\n1\n"), csv("A\n2\n"));
    expect(await refreshGoogle(page)).toEqual({});
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(updateTag).toHaveBeenCalledExactlyOnceWith(`google:${URL_}`);
  });
  it("waits 30 seconds between tries", async () => {
    const fetch = later(1000, csv("A\n1\n"));
    expect((await refreshGoogle(page)).error).toContain("30 seconds");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(updateTag).not.toHaveBeenCalled();
  });
  it("keeps the old copy when Google doesn't answer", async () => {
    later(30_000, csv("A\n1\n"), new Response("", { status: 503 }));
    expect((await refreshGoogle(page)).error).toContain("last copy");
    expect(updateTag).not.toHaveBeenCalled();
  });
});
