import { describe, expect, it } from "vitest";
import { markdownToHtml } from "./markdown";
import { richText } from "./rich-text";
import { textKind } from "./text-kind";

const show = (source: string) => richText(markdownToHtml(source)).html.replace(/\n/g, "");

describe("textKind", () => {
  it.each([
    ["We play Tuesdays.\n\nTwo seasons a year.", "text"],
    ["Score 5 * 3 * 2, team #1, call 555-010-0123 - ask for Robin", "text"],
    ["#1 seed plays at 6:30", "text"],
    ["Read <b>this</b>\nthen that", "text"],
    ["# House rules\nBe kind.", "markdown"],
    ["Bring:\n- a light shirt\n- a dark shirt", "markdown"],
    ["1. Sign up\n2. Pay", "markdown"],
    ["Be **on time**", "markdown"],
    ["Be *kind*.", "markdown"],
    ["[Sign up](https://example.com)", "markdown"],
    ["Level | Night\n--- | ---\nA | Tuesday", "markdown"],
    ["<h2>Rules</h2>\n- not a list\n**not bold**", "html"],
    ["<style>\n/* */\n# x {}\n* { margin: 0 }\n</style>\n<p>Hi</p>", "html"],
    ['<template data-sheet="x"><b>{{A}}</b></template>', "html"],
    ["# Rules\n\n<details><summary>Rain</summary>\n\nWe wait.\n\n</details>", "markdown"],
  ])("%j is %s", (source, kind) => expect(textKind(source)).toBe(kind));
});

describe("markdownToHtml", () => {
  it("leaves HTML and plain text alone", () => {
    for (const s of ["<p>**x**</p>", "a\nb"]) expect(markdownToHtml(s)).toBe(s);
  });
  it("shows headings, lists, line breaks and tables", () => {
    expect(show("# Rules\n## Subs\nUp to **two**\neach match\n\n1. One\n   - In")).toBe(
      "<h2>Rules</h2><h3>Subs</h3><p>Up to <strong>two</strong><br />each match</p><ol><li>One<ul><li>In</li></ul></li></ol>",
    );
    expect(show("## Only this")).toBe("<h2>Only this</h2>");
    expect(show("a | b\n--- | ---\n1 | 2")).toContain("<td>1</td><td>2</td>");
  });
  it("is cleaned like any HTML", () => {
    expect(show("# x\n<script>alert(1)</script>\n[a](javascript:alert(1)) ![b](/api/x)")).not.toMatch(/script|<img|api/);
    expect(show('# x\n\n<iframe src="https://evil.example"></iframe>')).toBe("<h2>x</h2>");
  });
  it("can hold a sheet, a Doc or an embed", () => {
    expect(markdownToHtml('# Rules\n\n<div data-doc="https://docs.google.com/document/d/e/X/pub" data-collapse="h3"></div>')).toContain(
      '<div data-doc="https://docs.google.com/document/d/e/X/pub" data-collapse="h3"></div>',
    );
  });
  it("stays quick on a long, awkward page", () => {
    const start = Date.now();
    for (const s of ["**a ", "[a](", "*a", "> ", "`", "- ", "| ", "-", "|-", " ", "#", "<!--", "<style>"]) {
      const long = s.repeat(100_000 / s.length);
      textKind(`${long}x`);
      show(`# x\n${long}x`);
    }
    expect(Date.now() - start).toBeLessThan(5000);
  });
});
