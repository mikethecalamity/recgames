import { describe, expect, it } from "vitest";
import { richText } from "./rich-text";

const html = (s: string) => richText(s).html;

describe("richText", () => {
  it("keeps plain text as typed, line breaks included", () => {
    expect(html("Games at 6 & 7\nBring < 2 balls\n\nSee you there\n")).toBe(
      "Games at 6 &amp; 7<br />Bring &lt; 2 balls<br /><br />See you there",
    );
  });
  it("leaves HTML that lays itself out alone", () => {
    expect(html("<h1>Rules</h1>\n<p><b>One</b></p>")).toBe("<h2>Rules</h2>\n<p><b>One</b></p>");
  });
  it("removes scripts, forms, and anything that could cover the page", () => {
    const out = html(
      `<script>alert(1)</script><style>*{}</style><img src=x onerror=alert(1)><a href="javascript:alert(1)">x</a>` +
        `<form action="https://evil.example"><input name=password></form><svg onload=alert(1)></svg>` +
        `<div class="fixed inset-0" id="a" style="position:fixed;text-align:center" onclick="x()">Hi</div>`,
    );
    expect(out).not.toMatch(/script|style>|onerror|onclick|onload|javascript|form|input|svg|class|id=|fixed/);
    expect(out).toContain('<div style="text-align:center">Hi</div>');
  });
  it("keeps pictures from other sites, never an address on ours", () => {
    expect(html('<img src="https://img.example/a.png" alt="Team">')).toContain('src="https://img.example/a.png"');
    expect(html('<img src="/auth/confirm?token_hash=x"><img src="//x.example/a.png"><img src="http://x.example/a.png">')).toBe("");
  });
  it("shows YouTube and Google embeds, sandboxed", () => {
    for (const src of [
      "https://www.youtube.com/embed/abc123?si=x",
      "//www.youtube.com/embed/videoseries?list=PL1",
      "https://docs.google.com/spreadsheets/d/e/2PACX/pubhtml?gid=1&single=true",
      "https://docs.google.com/document/d/e/2PACX/pub?embedded=true",
      "https://calendar.google.com/calendar/embed?src=x",
      "https://www.google.com/maps/embed?pb=x",
    ]) {
      const r = richText(`Watch:\n<iframe width="800" height="1200px" src="${src}" onload="x()"></iframe>`);
      expect(r.blocked).toBe(false);
      expect(r.html).toMatch(/^Watch:<br \/><iframe src="https:\/\/[^"]+"[^>]* height="1200"[^>]* sandbox="[^"]+"[^>]*><\/iframe>$/);
      expect(r.html).not.toMatch(/top-navigation|onload/);
    }
  });
  it("leaves out every other embed and says so", () => {
    for (const src of [
      "https://evil.example/embed/1",
      "https://www.youtube.com.evil.example/embed/1",
      "https://evil.example\\@www.youtube.com/embed/1",
      "https://www.youtube.com@evil.example/embed/1",
      "http://www.youtube.com/embed/1",
      "https://www.youtube.com/redirect?q=evil",
      "https://www.google.com/url?q=evil",
      "javascript:alert(1)",
      "data:text/html,x",
      "",
    ]) {
      expect(richText(`Hi <iframe src="${src}" srcdoc="<b>x</b>"></iframe>`)).toEqual({ html: "Hi ", blocked: true });
    }
  });
});
