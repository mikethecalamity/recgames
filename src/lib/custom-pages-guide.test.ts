import { describe, expect, it } from "vitest";
import { agentMarkdown, SECTIONS } from "./custom-pages-guide";
import { fillDocs } from "./doc-html";
import { richText, TAGS } from "./rich-text";
import { fillSheets } from "./sheet-html";

const examples = SECTIONS.flatMap((s) => s.blocks.flatMap((b) => (typeof b === "object" && "code" in b ? [{ ...b, title: s.title }] : [])));

describe("the custom pages guide", () => {
  it.each(examples)("$title: its example works on a real page", async ({ code, sheet, doc }) => {
    const docs = await fillDocs(code, async () => doc ?? null);
    const filled = await fillSheets(docs.source, async () => sheet ?? null);
    expect([...docs.problems, ...filled.problems]).toEqual([]);
    const { html, blocked } = richText(filled.source);
    expect(blocked).toBe(false);
    expect(html).not.toMatch(/blocked|\{\{|Couldn't load/);
    // Nothing it uses is taken out
    for (const [, tag] of code.matchAll(/<([a-z]\w*)/g)) if (tag !== "template") expect(html).toContain(`<${tag}`);
  });
  it("gives an agent the whole guide, the allowed tags and a starting point that works", () => {
    const md = agentMarkdown();
    for (const s of SECTIONS) expect(md).toContain(`## ${s.title}`);
    for (const e of examples) expect(md).toContain(e.code);
    for (const t of TAGS) expect(md).toContain(`\`${t}\``);
    const start = /## A starting point\s+```html\n([\s\S]*?)```/.exec(md)![1];
    expect(richText(start).html).toContain("light-dark(#ffffff, #171717)");
    expect(richText(start).html).not.toContain("blocked");
  });
});
