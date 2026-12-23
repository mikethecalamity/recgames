import { marked, type Tokens } from "marked";
import { textKind } from "./text-kind";

/**
 * What an admin typed, with Markdown turned into HTML; HTML and plain text come back as they are. A single line break shows
 * as one. Not cleaned: richText does that. With a # heading, every heading moves down a level, as the page's title is its h1.
 */
export function markdownToHtml(source: string): string {
  if (textKind(source) !== "markdown") return source;
  try {
    const tokens = marked.lexer(source, { gfm: true, breaks: true });
    const headings: Tokens.Heading[] = [];
    marked.walkTokens(tokens, (t) => {
      if (t.type === "heading") headings.push(t as Tokens.Heading);
    });
    if (headings.some((h) => h.depth === 1)) for (const h of headings) h.depth = Math.min(6, h.depth + 1);
    return marked.parser(tokens, { gfm: true, breaks: true });
  } catch {
    return source; // nested thousands deep: a public page must still open
  }
}
