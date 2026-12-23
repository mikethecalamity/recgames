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
  it("keeps the design of HTML with its own <style>, and nothing that runs", () => {
    const r = richText(
      `<style>.card{color:red}@container (width<300px){p{color:blue}}</style><section class="card" id="r" aria-label="Rules" onclick="x()">` +
        `<h1>Hi</h1><details open><summary>More</summary><dl><dt>Early</dt><dd>6:30</dd></dl></details><script>alert(1)</script></section>`,
    );
    expect(r.styled).toBe(true);
    expect(r.html).toContain(".card{color:red}@container (width<300px){p{color:blue}}</style>");
    expect(r.html).toContain('<section class="card" id="r" aria-label="Rules"><h1>Hi</h1><details open');
    expect(r.html).toContain("<dl><dt>Early</dt><dd>6:30</dd></dl>");
    expect(r.html).not.toMatch(/script|onclick/);
  });
  it("lets styles load pictures from other sites only, however it's written", () => {
    const load = [
      "url(/auth/confirm)",
      'url("//x.example/a")',
      "URL( 'http://x.example/a')",
      "\\75 rl(/a)",
      "\\000075\r\nrl(/a)",
      "u\\rl(/a)",
      "ur\\6\\63 (/a)",
      'image-set("/a" 1x)',
      'image\\-set("/a" 1x)',
      'src("/a")',
      "url(\u00a0https://a/../../../../a)",
    ];
    for (const v of load) {
      expect(html(`<style>p{background:${v}}</style><p>x</p>`)).toContain("{background:blocked(");
      expect(html(`<p style='background:${v.replaceAll("'", "&#39;")}'>x</p>`)).not.toMatch(/url|set|src|75|63/i);
    }
    expect(html('<style>@import "/a";@\\69mport "/b";</style><p>x</p>')).not.toMatch(/@import|69/);
    const fine = 'p{background:url("https://img.example/a.png"),url(data:image/png;base64,AA)}p::before{content:"\\2014"}';
    expect(html(`<style>${fine}</style><p>x</p>`)).toContain(fine);
  });
  it("can't end its styles early", () => {
    const out = html(`<style>a{}</sty</style><p>x</p><style>b{content:"</template><img src=x onerror=x()>"}</style>`);
    expect(out.match(/<\//g)).toHaveLength(2); // the style's own end, and the paragraph's
  });
  it("makes a picture with data-zoom a button, named by its alt, that opens itself or a larger one", () => {
    const big = (v: string) => /data-zoom(?:="([^"]*)")?/.exec(html(`<img src="https://a.example/s.jpg" alt="Fall champions" ${v}>`))?.[1];
    expect(html('<img src="https://a.example/s.jpg" alt="Fall champions" data-zoom>')).toMatch(
      /alt="Fall champions".* role="button" tabindex="0" aria-haspopup="dialog"/,
    );
    expect(big('data-zoom="https://a.example/l.jpg"')).toBe("https://a.example/l.jpg");
    for (const v of ["", "/auth/confirm", "http://a.example/l.jpg", "javascript:alert(1)"])
      expect(html(`<img src="https://a.example/s.jpg" data-zoom="${v}">`)).toMatch(/ data-zoom /);
    expect(html('<img src="https://a.example/s.jpg" data-zoom>')).toContain('aria-label="Photo"');
    expect(html('<img src="https://a.example/s.jpg" alt="" tabindex="5">')).not.toMatch(/tabindex|role|zoom/);
  });
  it("removes scripts, forms, and names the site's own styles use", () => {
    const out = html(
      `<script>alert(1)</script><style></style><img src=x onerror=alert(1)><a href="javascript:alert(1)">x</a>` +
        `<form action="https://evil.example"><input name=password></form><svg onload=alert(1)></svg>` +
        `<div class="fixed inset-0" id="a" style="position:fixed;text-align:center" onclick="x()">Hi</div>`,
    );
    expect(out).not.toMatch(/script|style>|onerror|onclick|onload|javascript|form|input|svg|class|id=/);
    expect(out).toContain('<div style="position:fixed;text-align:center">Hi</div>'); // held in by its box: .rich-text's contain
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
      expect(richText(`Hi <iframe src="${src}" srcdoc="<b>x</b>"></iframe>`)).toEqual({ html: "Hi ", blocked: true, styled: false });
    }
  });
});
