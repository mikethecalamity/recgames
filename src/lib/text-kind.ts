export type TextKind = "html" | "markdown" | "text";

const LAYOUT = /<(style|section|article|details|dl|p|div|br|h[1-6]|ul|ol|table|blockquote|hr|pre|template)\b/i;
const HEADING = /^ {0,3}#{1,6}[ \t]+\S/m;
const MARKS = [
  HEADING,
  /^ {0,3}([-*+]|\d{1,9}[.)])[ \t]+\S/m, // a list
  /^ {0,3}>[ \t]*\S/m, // a quote
  /^ {0,3}(```|~~~)/m, // a block of code
  /^ {0,3}(-{3,}|\*{3,}|_{3,})[ \t]*$/m, // a line across
  /\|[ \t]*:?-{3}|-{3}:?[ \t]*\|/, // a table's second row (no open-ended repeats: slow on a long line of dashes)
  /(\*\*|__)[^\s*_][^\n]{0,500}?\1/, // bold
  /(^|[\s(])\*[^\s*][^*\n]{0,500}\*(?![\w*])/m, // italic
  /\]\((https?:|mailto:|tel:)/i, // a link or a picture
  /`[^`\n]+`/, // code
];

/**
 * What an admin typed: HTML has layout tags, Markdown has its marks, and anything else is plain text. With both, a line
 * starting with # makes it Markdown, which can have HTML inside; without one it's HTML, where the same marks are only text.
 */
export function textKind(source: string): TextKind {
  // CSS and comments aren't the page's text
  const text = source.replace(/<style\b[^<>]*>[\s\S]*?(<\/style\s*>|$)/gi, "<style>").replace(/<!--[\s\S]*?(-->|$)/g, "");
  if (LAYOUT.test(text)) return HEADING.test(text) ? "markdown" : "html";
  return MARKS.some((m) => m.test(text)) ? "markdown" : "text";
}
