import { parseDocument } from "htmlparser2";
import { attribute, encode } from "./html-text";

// <div data-doc="published Google Doc link"> in an organization's own HTML: the Doc's text goes inside it, without
// Google's look. The result still goes through richText, which decides what may be shown.

const HOLDER = /<[a-z][\w-]*\b(?=[^>]*\sdata-doc\s*=)([^>]*)>/gi;
const MAX_DOCS = 10;
const MAX_TEXT = 1_000_000;
const FAILED = "<p>Couldn&#39;t load this content.</p>";

/** One top-level piece of a Doc: a paragraph, heading, list or table. */
export type DocBlock = { tag: string; html: string };
/** A Doc's pieces, or null when it isn't published. Throws when Google can't be reached. */
export type LoadDoc = (url: string) => Promise<DocBlock[] | null>;

/** The address the server reads for a published Doc's link in any form; null for anything else. */
export function docPageUrl(link: string): string | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  const id = /^\/document\/d\/((?:e\/)?[\w-]+)\/pub\/?$/.exec(url.pathname)?.[1];
  if (url.protocol !== "https:" || url.host !== "docs.google.com" || url.username || !id) return null;
  return `https://docs.google.com/document/d/${id}/pub?embedded=true`; // this form has no Google banner
}

type ChildNode = ReturnType<typeof parseDocument>["children"][number];
type Element = Extract<ChildNode, { attribs: unknown }>;
const isElement = (n: ChildNode): n is Element => "attribs" in n;
const classesOf = (e: Element) => (e.attribs.class ?? "").split(/\s+/);
const isBlank = (html: string) => !html.replace(/<[^>]*>/g, "").trim();
const COUNTERS: Record<string, string> = { "lower-latin": "a", "upper-latin": "A", "lower-roman": "i", "upper-roman": "I" };

function find(nodes: ChildNode[], wanted: (e: Element) => boolean): Element | null {
  for (const n of nodes) {
    if (!isElement(n)) continue;
    const hit = wanted(n) ? n : find(n.children, wanted);
    if (hit) return hit;
  }
  return null;
}

/** Where a link really goes: Google sends its Docs' links through its own site. */
function realLink(href: string): string | null {
  try {
    const url = new URL(href); // a link inside the Doc ("#h.abc") has nowhere to go here
    return url.hostname === "www.google.com" && url.pathname === "/url" ? url.searchParams.get("q") : href;
  } catch {
    return null;
  }
}

/** The text of a published Doc's page: headings one level down, real nested lists, bold, italic, links and simple tables. */
export function docBlocks(page: string): DocBlock[] {
  const dom = parseDocument(page).children;
  const body = find(dom, (e) => classesOf(e).includes("doc-content"));
  if (!body) throw new Error("Not a Google Doc");
  const css = [...page.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join("\n");
  // Google's bold and italic are classes: .c4{font-weight:700}. Later rules win.
  const looks = [...css.matchAll(/\.(c\d+)\{([^}]*)\}/g)].map(([, name, rules]) => ({
    name,
    weight: /(?:^|;)font-weight:(\w+)/.exec(rules)?.[1],
    slant: /(?:^|;)font-style:(\w+)/.exec(rules)?.[1],
  }));
  const letters = new Map(
    [...css.matchAll(/\.(lst-[\w-]+)>li:before\{content:[^}]*?counter\([^,)]*,\s*([\w-]+)\)/g)].map(([, list, kind]) => [
      list,
      COUNTERS[kind],
    ]),
  );

  const inline = (nodes: ChildNode[]): string =>
    nodes
      .map((n) => {
        if (n.type === "text") return encode(n.data);
        if (!isElement(n)) return "";
        if (n.name === "br") return "<br>";
        if (n.name === "style" || n.name === "script") return "";
        let html = inline(n.children);
        if (isBlank(html)) return html;
        if (n.name === "a") {
          const href = realLink(n.attribs.href ?? "");
          return href ? `<a href="${encode(href)}">${html}</a>` : html;
        }
        const mine = looks.filter((l) => classesOf(n).includes(l.name));
        const weight = mine.findLast((l) => l.weight)?.weight;
        if (n.name === "em" || n.name === "i" || mine.findLast((l) => l.slant)?.slant === "italic") html = `<em>${html}</em>`;
        if (n.name === "strong" || n.name === "b" || weight === "bold" || Number(weight) >= 600) html = `<strong>${html}</strong>`;
        return html;
      })
      .join("")
      // One bold phrase is often several pieces
      .replace(/<\/(strong|em)>(\s*)<\1>/g, "$2");

  type List = { tag: string; id: string; attributes: string; items: { html: string; lists: List[] }[] };
  const listHtml = (l: List): string =>
    `<${l.tag}${l.attributes}>${l.items.map((i) => `<li>${i.html}${i.lists.map(listHtml).join("")}</li>`).join("")}</${l.tag}>`;

  /** Lists in a row, nested by the level in Google's class (lst-kix_abc-1). */
  function nest(lists: Element[]): List[] {
    const top: List[] = [];
    let open: { level: number; list: List }[] = [];
    for (const e of lists) {
      const id = classesOf(e).find((c) => c.startsWith("lst-")) ?? "";
      const level = Number(/-(\d+)$/.exec(id)?.[1] ?? 0);
      open = open.filter((o) => o.level <= level);
      const same = open.at(-1);
      const items = e.children
        .filter(isElement)
        .filter((c) => c.name === "li")
        .map((c) => ({ html: cell(c), lists: [] }));
      if (
        same?.level === level &&
        same.list.tag === e.name &&
        (e.name === "ul" || (same.list.id === id && !classesOf(e).includes("start")))
      ) {
        same.list.items.push(...items);
        continue;
      }
      if (same?.level === level) open.pop();
      const type = letters.get(id);
      const start = Number(e.attribs.start);
      const numbering = e.name === "ol" ? `${type ? ` type="${type}"` : ""}${start > 1 ? ` start="${start}"` : ""}` : "";
      const list = { tag: e.name, id, attributes: numbering, items };
      (open.at(-1)?.list.items.at(-1)?.lists ?? top).push(list);
      open.push({ level, list });
    }
    return top;
  }

  /** A list item's or table cell's insides: plain when it's one line of text */
  function cell(e: Element): string {
    const inner = blocks(e.children);
    return inner.length === 1 && inner[0].tag === "p" ? inner[0].html.slice(3, -4) : inner.map((b) => b.html).join("");
  }

  const span = (e: Element, name: string) => (Number(e.attribs[name]) > 1 ? ` ${name}="${Number(e.attribs[name])}"` : "");
  function table(e: Element): string {
    const inner = e.children
      .filter(isElement)
      .map((c) => {
        if (/^(tbody|thead|tfoot|tr)$/.test(c.name)) return `<${c.name}>${table(c)}</${c.name}>`;
        return /^t[dh]$/.test(c.name) ? `<${c.name}${span(c, "colspan")}${span(c, "rowspan")}>${cell(c)}</${c.name}>` : "";
      })
      .join("");
    return inner;
  }

  function blocks(nodes: ChildNode[]): DocBlock[] {
    const out: DocBlock[] = [];
    let loose: ChildNode[] = []; // text and spans outside any paragraph
    let lists: Element[] = [];
    const add = (tag: string, html: string) => {
      if (!isBlank(html)) out.push({ tag, html: `<${tag}>${html}</${tag}>` });
    };
    const flush = () => {
      add("p", inline(loose));
      loose = [];
      out.push(...nest(lists).map((l) => ({ tag: l.tag, html: listHtml(l) })));
      lists = [];
    };
    for (const n of nodes) {
      if (!isElement(n)) {
        if (n.type !== "text" || (!loose.length && !n.data.trim())) continue;
        if (lists.length) flush();
        loose.push(n);
        continue;
      }
      const isList = n.name === "ul" || n.name === "ol";
      if (/^(span|a|b|i|strong|em|br|sup|sub)$/.test(n.name)) {
        if (lists.length) flush();
        loose.push(n);
        continue;
      }
      if (!isList || loose.length) flush();
      if (isList) lists.push(n);
      else if (n.name === "p") add("p", inline(n.children));
      else if (/^h[1-6]$/.test(n.name)) add(`h${Math.min(6, Number(n.name[1]) + 1)}`, inline(n.children));
      else if (n.name === "table") add("table", table(n));
      else if (n.name !== "style" && n.name !== "script") out.push(...blocks(n.children));
    }
    flush();
    return out;
  }

  const all = blocks(body.children);
  if (all.reduce((sum, b) => sum + b.html.length, 0) > MAX_TEXT) throw new Error("too big");
  return all;
}

const levelOf = (b: DocBlock) => (/^h[1-6]$/.test(b.tag) ? Number(b.tag[1]) : Infinity);

/** With `collapse` ("h3"), each such heading opens and closes what's under it, up to the next heading as big or bigger. */
function layOut(blocks: DocBlock[], collapse: string): string {
  const level = /^h[1-6]$/.test(collapse) ? Number(collapse[1]) : 0;
  let html = "";
  let open = false;
  for (const b of blocks) {
    if (levelOf(b) <= level && open) {
      html += "</details>";
      open = false;
    }
    if (levelOf(b) === level) {
      html += `<details><summary>${b.html}</summary>`;
      open = true;
    } else html += b.html;
  }
  return open ? `${html}</details>` : html;
}

/** `source` with the text of its Docs filled in. `problems` are for the admin; visitors only see that it's missing. */
export async function fillDocs(source: string, load: LoadDoc): Promise<{ source: string; problems: string[] }> {
  const found = [...source.matchAll(HOLDER)];
  const problems = new Set<string>();
  const loaded = new Map<string, ReturnType<LoadDoc>>();
  const filled = await Promise.all(
    found.map(async ([, attributes], i) => {
      const fail = (problem: string) => {
        problems.add(problem);
        return FAILED;
      };
      if (i >= MAX_DOCS) return fail(`Only ${MAX_DOCS} Google Docs fit on one page.`);
      const url = docPageUrl(attribute(attributes, "data-doc"));
      if (!url)
        return fail("That isn't a published Google Doc's link. In Google Docs, use File > Share > Publish to web and paste that link.");
      try {
        if (!loaded.has(url)) loaded.set(url, load(url));
        const blocks = await loaded.get(url)!;
        if (!blocks) return fail("That Doc isn't published. In Google Docs, use File > Share > Publish to web.");
        if (!blocks.length) problems.add("The Doc has no text.");
        const collapse = attribute(attributes, "data-collapse").toLowerCase();
        if (collapse && !blocks.some((b) => b.tag === collapse))
          problems.add(
            `The Doc has nothing to collapse at "${collapse}". Headings count one level down here: Google's Heading 2 is h3. Bold text isn't a heading.`,
          );
        return layOut(blocks, collapse);
      } catch (e) {
        return fail(
          (e as Error).message === "too big" ? "That Doc is too big to show." : "Couldn't get that Doc from Google. Try again in a minute.",
        );
      }
    }),
  );
  let out = "";
  let at = 0;
  found.forEach((m, i) => {
    const end = m.index + m[0].length;
    out += source.slice(at, end) + filled[i];
    at = end;
  });
  return { source: out + source.slice(at), problems: [...problems] };
}
