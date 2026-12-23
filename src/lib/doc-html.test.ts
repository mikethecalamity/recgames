import { describe, expect, it, vi } from "vitest";
import { docBlocks, docPageUrl, fillDocs } from "./doc-html";
import { richText } from "./rich-text";

const CSS =
  '.lst-kix_n-1>li:before{content:"" counter(lst-ctn-kix_n-1,lower-latin) ". "}.lst-kix_n-0>li:before{content:"" counter(lst-ctn-kix_n-0,decimal) ". "}' +
  '.c1{color:#000;font-weight:400;font-style:normal}.c2{font-weight:700;font-family:"Arial"}.c3{font-style:italic}.c4{height:11pt}';
const doc = (body: string) =>
  `<!DOCTYPE html><head><script>x("<p>no</p>")</script></head><style type="text/css">${CSS}</style><div class="c9 doc-content">${body}</div><script>y()</script>`;
const LINK = "https://docs.google.com/document/d/e/ID/pub";
const show = async (body: string, attributes = "") => {
  const r = await fillDocs(`<div data-doc="${LINK}"${attributes}></div>`, async () => docBlocks(doc(body)));
  return { html: richText(r.source).html.slice(5, -6), problems: r.problems };
};

describe("docPageUrl", () => {
  it("takes every published link", () => {
    for (const path of ["e/2PACX-a_b", "1w9-x_Y"])
      for (const end of ["pub", "pub?embedded=true"])
        expect(docPageUrl(`https://docs.google.com/document/d/${path}/${end}`)).toBe(
          `https://docs.google.com/document/d/${path}/pub?embedded=true`,
        );
  });
  it("refuses everything else", () => {
    for (const bad of [
      "http://docs.google.com/document/d/ID/pub",
      "https://docs.google.com.x.example/document/d/ID/pub",
      "https://docs.google.com:8443/document/d/ID/pub",
      "https://docs.google.com/document/d/ID/edit",
      "https://docs.google.com/spreadsheets/d/ID/pub",
      "https://x.example/document/d/ID/pub",
      "",
    ])
      expect(docPageUrl(bad)).toBeNull();
  });
});

describe("a Doc's text", () => {
  it("keeps bold and italic, and drops Google's look, spans and empty paragraphs", async () => {
    const { html, problems } = await show(
      '<p class="c5"><span class="c2">Be </span><span class="c2">early</span><span class="c1"> &amp; </span><span class="c2 c3">warm up</span></p>' +
        '<p class="c4"><span class="c1"></span></p><p><span class="c2"> </span></p><p class="c5"><span class="c1 c3">Thanks</span></p>',
    );
    expect(html).toBe("<p><strong>Be early</strong> &amp; <strong><em>warm up</em></strong></p><p><em>Thanks</em></p>");
    expect(problems).toEqual([]);
  });
  it("rebuilds nested lists from flat ones", async () => {
    const ul = (level: number, text: string, start = "") =>
      `<ul class="c0 lst-kix_a-${level}${start}"><li class="c3 li-bullet-0"><span class="c1">${text}</span></li></ul>`;
    expect((await show(ul(0, "A", " start") + ul(1, "A1", " start") + ul(2, "A1x", " start") + ul(1, "A2") + ul(0, "B"))).html).toBe(
      "<ul><li>A<ul><li>A1<ul><li>A1x</li></ul></li><li>A2</li></ul></li><li>B</li></ul>",
    );
    // A paragraph between them ends the list
    expect((await show(ul(0, "A", " start") + "<p>Then</p>" + ul(0, "B"))).html).toBe("<ul><li>A</li></ul><p>Then</p><ul><li>B</li></ul>");
  });
  it("keeps numbers and letters, picking up where a list left off", async () => {
    const ol = (level: number, text: string, more: string) => `<ol class="c0 lst-kix_n-${level}${more}><li><span>${text}</span></li></ol>`;
    const { html } = await show(
      ol(0, "One", ' start" start="1"') +
        ol(1, "Sub", ' start" start="1"') +
        ol(0, "Two", '" start="2"') +
        "<p>Note</p>" +
        ol(0, "Three", '" start="3"'),
    );
    expect(html).toBe('<ol><li>One<ol type="a"><li>Sub</li></ol></li><li>Two</li></ol><p>Note</p><ol start="3"><li>Three</li></ol>');
  });
  it("keeps bold that's on the link itself", async () => {
    expect((await show('<p><a class="c2" href="https://google.com/url?q=https://x.example/">x</a></p>')).html).toMatch(
      /href="https:\/\/x\.example\/"[^>]*><strong>x<\/strong><\/a>/,
    );
  });
  it("unwraps links, and drops ones that go nowhere or run something", async () => {
    const a = (href: string) => `<p><span><a class="c2" href="${href}">x</a></span></p>`;
    const { html } = await show(
      a("https://www.google.com/url?q=https://x.example/r?a%3D1%26b%3D2&amp;sa=D&amp;usg=z") +
        a("mailto:hi@x.example") +
        a("#h.abc") +
        a("https://www.google.com/url?q=javascript:alert(1)&amp;sa=D"),
    );
    expect(html).toContain('href="https://x.example/r?a=1&amp;b=2"');
    expect(html).toContain('href="mailto:hi@x.example"');
    expect(html).not.toMatch(/#h|javascript|google\.com|class=/);
  });
  it("keeps simple tables, and text that looks like HTML as text", async () => {
    const { html } = await show(
      '<table class="c9"><colgroup><col></colgroup><tbody><tr class="c1"><td class="c2" colspan="2" rowspan="1"><p><span>&lt;script&gt;</span></p></td><td><p>a</p><p>b</p></td></tr></tbody></table><hr><img src="https://x.example/a.png">',
    );
    expect(html).toBe('<table><tbody><tr><td colspan="2">&lt;script&gt;</td><td><p>a</p><p>b</p></td></tr></tbody></table>');
  });
  it("moves headings down one level and collapses the ones asked for", async () => {
    const body =
      "<h1>Rules</h1><p>Intro</p><h2><span>Subs</span></h2><p>One</p><h3>Detail</h3><p>Two</p><h2>Dues</h2><p>Three</p><h1>End</h1><p>Four</p><h6>Tiny</h6>";
    expect((await show(body)).html).toMatch(/^<h2>Rules<\/h2>.*<h3>Subs<\/h3>.*<h4>Detail<\/h4>.*<h6>Tiny<\/h6>$/);
    const { html, problems } = await show(body, ' data-collapse="h3"');
    expect(html).toBe(
      "<h2>Rules</h2><p>Intro</p><details><summary><h3>Subs</h3></summary><p>One</p><h4>Detail</h4><p>Two</p></details>" +
        "<details><summary><h3>Dues</h3></summary><p>Three</p></details><h2>End</h2><p>Four</p><h6>Tiny</h6>",
    );
    expect(problems).toEqual([]);
    expect((await show("<p><b>Subs</b></p>", ' data-collapse="h3"')).problems[0]).toContain("Bold text isn't a heading");
  });
});

describe("fillDocs", () => {
  it("isn't slowed down by odd HTML", async () => {
    const start = performance.now();
    for (const odd of ["<" + "a-".repeat(50_000), "<a".repeat(50_000), "<a ".repeat(33_000), "<a data-doc=".repeat(8000)])
      expect((await fillDocs(odd, vi.fn())).source).toBe(odd);
    expect(performance.now() - start).toBeLessThan(1000);
  });
  it("leaves the rest of the page as it is", async () => {
    const r = await fillDocs(
      `<section class="rules"><style>.rules h2{color:red}</style><div data-doc='${LINK}'></div><p>After</p></section>`,
      async () => [{ tag: "h2", html: "<h2>Hi</h2>" }],
    );
    expect(richText(r.source).html).toContain('<section class="rules"><div><h2>Hi</h2></div><p>After</p></section>');
  });
  it("tells the admin what's wrong and visitors only that it's missing", async () => {
    const load = vi.fn(async () => null);
    const bad = await fillDocs('<div data-doc="https://x.example/doc"></div>', load);
    expect(load).not.toHaveBeenCalled();
    expect(richText(bad.source).html).toBe("<div><p>Couldn't load this content.</p></div>");
    expect((await fillDocs(`<div data-doc="${LINK}"></div>`, load)).problems[0]).toContain("isn't published");
    const down = await fillDocs(`<div data-doc="${LINK}"></div>`, async () => Promise.reject(new Error("down")));
    expect(down.problems[0]).toContain("Couldn't get that Doc");
    expect(down.source).toContain("load this content");
  });
});
