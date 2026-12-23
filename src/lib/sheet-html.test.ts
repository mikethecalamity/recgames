import { describe, expect, it, vi } from "vitest";
import { richText } from "./rich-text";
import { fillSheets, sheetCsvUrl } from "./sheet-html";

const LINK = "https://docs.google.com/spreadsheets/d/e/2PACX-abc_1/pub?gid=7&amp;single=true&amp;output=csv";
const page = (inner: string, link = LINK) => `<div class="grid"><template data-sheet="${link}">${inner}</template></div>`;
const show = async (inner: string, csv: string) => {
  const filled = await fillSheets(page(inner), async () => csv);
  return { html: richText(filled.source).html, problems: filled.problems };
};

describe("sheetCsvUrl", () => {
  const csv = "https://docs.google.com/spreadsheets/d/e/ID/pub?gid=7&single=true&output=csv";
  it("takes either published link and keeps its tab", () => {
    expect(sheetCsvUrl("https://docs.google.com/spreadsheets/d/e/ID/pub?gid=7&single=true&output=csv")).toBe(csv);
    expect(sheetCsvUrl("https://docs.google.com/spreadsheets/d/e/ID/pubhtml?gid=7&single=true")).toBe(csv);
    expect(sheetCsvUrl("https://docs.google.com/spreadsheets/d/e/ID/pubhtml")).toBe(
      "https://docs.google.com/spreadsheets/d/e/ID/pub?single=true&output=csv",
    );
  });
  it("refuses everything else", () => {
    for (const bad of [
      "http://docs.google.com/spreadsheets/d/e/ID/pub",
      "https://docs.google.com.x.example/spreadsheets/d/e/ID/pub",
      "https://docs.google.com:8443/spreadsheets/d/e/ID/pub",
      "https://me@docs.google.com/spreadsheets/d/e/ID/pub",
      "https://docs.google.com/spreadsheets/d/ID/edit",
      "https://docs.google.com/document/d/e/ID/pub",
      "https://x.example/spreadsheets/d/e/ID/pub",
      "",
    ])
      expect(sheetCsvUrl(bad)).toBeNull();
  });
});

describe("fillSheets", () => {
  it("repeats its HTML for each row, in order, skipping empty ones", async () => {
    const { html, problems } = await show('<h3 title="{{ Season }}">{{Season}}</h3>', "Season,Captain\nFall,Jo\n,\nSpring,Sam\n");
    expect(html).toBe('<div><h3 title="Fall">Fall</h3><h3 title="Spring">Spring</h3></div>');
    expect(problems).toEqual([]);
  });
  it("shows values as text, and never fills a value in twice", async () => {
    const { html } = await show(
      '<p title="{{A}}">{{A}}</p><i>{{B}}</i>',
      `A,B\n"<script>alert(1)</script> ""q"" & 'r'",{{A}}<style>p{color:red}</style>\n`,
    );
    expect(html).not.toMatch(/<script|<style/);
    expect(html).toContain(">&lt;script&gt;alert(1)&lt;/script&gt; \"q\" &amp; 'r'</p>");
    expect(html).toContain("title=\"&lt;script&gt;alert(1)&lt;/script&gt; &quot;q&quot; &amp; 'r'\"");
    expect(html).toContain("<i>{{A}}&lt;style&gt;");
  });
  it("can't be given a script link, a handler or a picture on our site", async () => {
    const { html } = await show(
      '<a href="{{L}}">x</a><img src="{{P}}" alt="{{H}}"><div {{H}} style="background:{{C}}">y</div>',
      'L,P,H,C\njavascript:alert(1),/auth/confirm,"x"" onerror=""alert(1)",url(/auth/confirm)\n',
    );
    expect(html).not.toMatch(/javascript:|<img|[^;]" onerror|url\(/);
    expect((await show('<img src="{{P}}">', "P\nhttps://x.example/a.jpg\n")).html).toContain('src="https://x.example/a.jpg"');
  });
  it("fills in an iframe's address before checking the site", async () => {
    const frame = '<iframe src="https://www.youtube.com/embed/{{Video}}" title="{{Season}} finals"></iframe>';
    const ok = (await show(frame, "Video,Season\nabc_123,Fall\n")).html;
    expect(ok).toContain('src="https://www.youtube.com/embed/abc_123"');
    expect(ok).toContain('title="Fall finals"');
    for (const bad of ["https://x.example/", "//x.example/", "../redirect?q=x"])
      expect((await show('<iframe src="{{V}}"></iframe>', `V\n${bad}\n`)).html).toBe("<div></div>");
    expect((await show(frame, "Video,Season\n../redirect?q=https://x.example,Fall\n")).html).toBe("<div></div>");
  });
  it("reads commas, quotes and line breaks inside a cell", async () => {
    expect((await show("<p>{{N}}</p>", 'N\n"Jo, ""JJ"" Park\nSam Lee"\n')).html).toContain('<p>Jo, "JJ" Park\nSam Lee</p>');
  });
  it("leaves out data-if elements when the cell is empty", async () => {
    const { html } = await show(
      '<article><img data-if="Photo" src="{{Photo}}"><p data-if="Won &amp; lost">{{Won &amp; lost}} <b>!</b></p></article>',
      "Photo,Won & lost\nhttps://x.example/a.jpg,\n ,9 & 1\n",
    );
    expect(html.match(/<img/g)).toHaveLength(1);
    expect(html.match(/<p>/g)).toHaveLength(1);
    expect(html).toContain("<p>9 &amp; 1 <b>!</b></p>");
    expect(html).not.toContain("data-if");
  });
  it("shows data-if-empty elements for a blank cell, and neither kind for a dash", async () => {
    const { html, problems } = await show(
      '<article data-if="Video"><h3>{{Season}}</h3><iframe src="https://www.youtube.com/embed/{{Video}}"></iframe></article>' +
        '<article data-if-empty="Video"><h3>{{Season}}</h3><p><em>Coming soon</em></p></article><img data-if-empty="Video" src="https://x.example/soon.png">',
      "Season,Video\nFilled,abc\nBlank,\nSpaces,  \nDash, - \n",
    );
    expect(html.match(/<h3>\w+/g)).toEqual(["<h3>Filled", "<h3>Blank", "<h3>Spaces"]);
    expect(html.match(/<iframe/g)).toHaveLength(1);
    expect(html.match(/Coming soon/g)).toHaveLength(2);
    expect(html.match(/<img/g)).toHaveLength(2);
    expect(html).not.toContain("data-if");
    expect(problems).toEqual([]);
    expect((await show('<p data-if-empty="Vid">x</p>', "Video\na\n")).problems[0]).toContain('no column named "Vid"');
  });
  it("tells the admin what's wrong", async () => {
    expect((await show("<p>{{Sesaon}}</p>", "Season\nFall\n")).problems[0]).toContain('no column named "Sesaon". Its columns: Season');
    expect((await show("<p>{{Season}}</p>", "Season\n")).problems[0]).toContain("no rows");
    expect((await fillSheets(page("x"), async () => null)).problems[0]).toContain("isn't published");
    const many = await show("<p>{{N}}</p>", "N\n" + "1\n".repeat(1200));
    expect(many.html.match(/<p>/g)).toHaveLength(1000);
    expect(many.problems[0]).toContain("1,000");
  });
  it("stops before a page gets too big or too slow", async () => {
    const big = await show("{{A}}".repeat(19_000), `A\n${"x".repeat(50_000)}\n`);
    expect(big.html.length).toBeLessThan(100);
    expect(big.problems[0]).toContain("too much");
    const slow = await show('<p data-if="B">x</p>'.repeat(5000), "A,B\n" + "1,\n".repeat(1000));
    expect(slow.problems[0]).toContain("too much");
  });
  it("never asks for another site's address, and shows visitors a short message", async () => {
    const load = vi.fn();
    const r = await fillSheets(page("{{A}}", "https://x.example/a.csv"), load);
    expect(load).not.toHaveBeenCalled();
    expect(richText(r.source).html).toBe("<div><p>Couldn't load this data.</p></div>");
    const down = await fillSheets(page("{{A}}"), async () => Promise.reject(new Error("down")));
    expect(richText(down.source).html).toContain("Couldn't load this data.");
  });
  it("leaves other pages alone, and asks for a sheet once", async () => {
    expect((await fillSheets("Hi {{there}}", vi.fn())).source).toBe("Hi {{there}}");
    const load = vi.fn(async () => "A\n1\n");
    await fillSheets(page("{{A}}") + page("{{A}}"), load);
    expect(load).toHaveBeenCalledOnce();
  });
});
