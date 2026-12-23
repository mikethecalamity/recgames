import sanitizeHtml from "sanitize-html";

/** Tags that already break lines: with one of these, the text is laid out by its HTML and line breaks mean nothing. */
const LAID_OUT = /<(p|div|br|h[1-6]|ul|ol|table|blockquote|hr|pre)\b/i;

/** The address of an embed we allow (YouTube; Google Docs, Sheets, Slides, Forms, Calendar, Drive and Maps), or null. */
function embedUrl(src: string | undefined): string | null {
  let url: URL;
  try {
    url = new URL(src ?? "", "https://invalid.example");
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.port) return null;
  const { hostname: host, pathname: path } = url;
  const ok =
    (/^www\.youtube(-nocookie)?\.com$/.test(host) && path.startsWith("/embed/")) ||
    ["docs.google.com", "calendar.google.com", "drive.google.com"].includes(host) ||
    (host === "www.google.com" && path.startsWith("/maps/embed"));
  return ok ? url.href : null;
}

/**
 * What an admin typed (plain text or HTML), made safe to show on a public page: scripts, forms, classes and page-covering
 * styles are gone, and only embeds from YouTube and Google stay. `blocked`: an embed was left out.
 * Runs on the server every time it's shown, because an admin can write to the table without going through our editor.
 */
export function richText(source: string): { html: string; blocked: boolean } {
  let blocked = false;
  const plain = !LAID_OUT.test(source);
  const html = sanitizeHtml(source.trim(), {
    allowedTags: [
      ...["h2", "h3", "h4", "h5", "h6", "p", "div", "span", "br", "hr", "blockquote", "pre", "code", "ul", "ol", "li"],
      ...["b", "strong", "i", "em", "u", "s", "small", "sub", "sup", "a", "img", "iframe", "figure", "figcaption"],
      ...["table", "caption", "thead", "tbody", "tfoot", "tr", "th", "td"],
    ],
    allowedAttributes: {
      "*": ["style"],
      a: ["href", "target", "rel"],
      img: ["src", "alt", "width", "height", "loading"],
      iframe: ["src", "title", "height", "loading", "allowfullscreen", "sandbox"],
      th: ["colspan", "rowspan"],
      td: ["colspan", "rowspan"],
    },
    allowedStyles: { "*": { "text-align": [/^(left|right|center)$/] } },
    allowedSchemes: ["https", "http", "mailto", "tel"],
    allowedSchemesByTag: { img: ["https"], iframe: ["https"] },
    allowProtocolRelative: false,
    transformTags: {
      h1: "h2", // the page's title is its h1
      a: (tagName, a) => ({ tagName, attribs: { ...a, target: "_blank", rel: "noopener nofollow" } }),
      img: (tagName, a) => ({ tagName, attribs: { ...a, loading: "lazy" } }),
      iframe: (tagName, a) => {
        const src = embedUrl(a.src);
        if (!src) blocked = true;
        return {
          tagName,
          attribs: {
            src: src ?? "",
            title: a.title || "Embedded content",
            height: String(Math.min(20000, parseInt(a.height, 10) || 600)),
            loading: "lazy",
            allowfullscreen: "",
            // It can run itself, but never take over our page
            sandbox: "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation allow-forms",
          },
        };
      },
    },
    // Pictures come from other sites only: an address on ours could do something as the visitor
    exclusiveFilter: (f) => (f.tag === "iframe" && !f.attribs.src) || (f.tag === "img" && !/^https:\/\//i.test(f.attribs.src ?? "")),
    textFilter: (text) => (plain ? text.replace(/\r?\n/g, "<br />") : text),
  });
  return { html, blocked };
}
