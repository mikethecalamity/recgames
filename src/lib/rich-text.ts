import sanitizeHtml from "sanitize-html";

/** Tags that already break lines: with one of these, the text is laid out by its HTML and line breaks mean nothing. */
const LAID_OUT = /<(style|section|article|details|dl|p|div|br|h[1-6]|ul|ol|table|blockquote|hr|pre)\b/i;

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

/** Pictures come from other sites only: an address on ours could do something as the visitor */
const OTHER_SITE = /^https:\/\//i;

/** The tags a page can use (and h1, with its own <style>) */
export const TAGS = [
  ...["h2", "h3", "h4", "h5", "h6", "p", "div", "span", "br", "hr", "blockquote", "pre", "code", "ul", "ol", "li"],
  ...["b", "strong", "i", "em", "u", "s", "del", "small", "sub", "sup", "a", "img", "iframe", "figure", "figcaption"],
  ...["section", "article", "header", "footer", "aside", "details", "summary", "dl", "dt", "dd", "mark", "abbr", "time"],
  ...["table", "caption", "colgroup", "col", "thead", "tbody", "tfoot", "tr", "th", "td"],
];

/** What a page with its own <style> starts from (the site's styles don't reach it) */
const BASE =
  "img,iframe{max-width:100%}img{height:auto}iframe{width:100%;border:0}img[data-zoom]{cursor:zoom-in}a{color:#10a070}summary>:is(h2,h3,h4,h5,h6){display:inline}";

/** CSS that loads nothing but pictures from other sites, like <img>: an address on ours could do something as the visitor. */
function safeCss(css: string): string {
  // Letters and dashes can be written as codes (\75 rl = url): spell them out first, until none are left
  for (let was = "", round = 0; was !== css; round++) {
    if (round > 9) return ""; // nobody writes codes inside codes this deep
    was = css;
    css = css
      .replace(/\\([0-9a-f]{1,6})(?:\r\n|\s)?/gi, (code, hex) => {
        const letter = String.fromCharCode(parseInt(hex, 16) & 0xffff);
        return parseInt(hex, 16) < 128 && /[a-z-]/i.test(letter) ? letter : code;
      })
      .replace(/\\([g-z-])/gi, "$1");
  }
  return (
    css
      // CSS's own spaces only: \s has more, and CSS reads those as part of the address
      .replace(/@import/gi, "@blocked")
      .replace(/(image-set|image|src)\(/gi, "blocked(")
      .replace(/url\((?![ \t\r\n\f]*["']?(https:\/\/|data:image\/))/gi, "blocked(")
  );
}

/**
 * What an admin typed (plain text or HTML), made safe to show on a public page: scripts and forms are gone, and only
 * embeds from YouTube and Google stay. `blocked`: an embed was left out. `styled`: it has its own <style>, so its design is
 * kept. Show it with RichHtml only, whose box keeps styles from reaching or covering the rest of the page.
 * Runs on the server every time it's shown, because an admin can write to the table without going through our editor.
 */
export function richText(source: string): { html: string; blocked: boolean; styled: boolean } {
  let blocked = false;
  const css = [...source.matchAll(/<style\b[^<>]*>([\s\S]*?)(?:<\/style\s*>|$)/gi)].map((m) => m[1]).join("\n");
  const styled = !!css.trim();
  const plain = !LAID_OUT.test(source);
  const html = sanitizeHtml(source.trim(), {
    allowedTags: [...(styled ? ["h1"] : []), ...TAGS],
    allowedAttributes: {
      // Names for its own styles to use: they stay inside its box
      "*": ["style", "title", "role", "aria-*", ...(styled ? ["class", "id"] : [])],
      details: ["open", "name"],
      a: ["href", "target", "rel"],
      img: ["src", "alt", "width", "height", "loading", "data-zoom", "tabindex"],
      iframe: ["src", "title", "height", "loading", "allowfullscreen", "sandbox"],
      col: ["span"],
      ol: ["start", "type"],
      th: ["colspan", "rowspan", "scope"],
      td: ["colspan", "rowspan"],
    },
    allowedSchemes: ["https", "http", "mailto", "tel"],
    allowedSchemesByTag: { img: ["https"], iframe: ["https"] },
    allowProtocolRelative: false,
    transformTags: {
      ...(!styled && { h1: "h2" }), // the page's title is its h1
      "*": (tagName, a) => ({ tagName, attribs: a.style ? { ...a, style: safeCss(a.style) } : a }),
      a: (tagName, a) => ({ tagName, attribs: { ...a, target: "_blank", rel: "noopener nofollow" } }),
      img: (tagName, a) => {
        const attribs: sanitizeHtml.Attributes = { ...a, loading: "lazy" };
        delete attribs.tabindex;
        if ("data-zoom" in a) {
          // A button that opens it large (ZoomPhotos), named by its alt. It opens itself unless another address is given.
          Object.assign(attribs, { role: "button", tabindex: "0", "aria-haspopup": "dialog" });
          if (!OTHER_SITE.test(a["data-zoom"])) attribs["data-zoom"] = "";
          if (!a.alt?.trim()) attribs["aria-label"] ||= "Photo";
        }
        return { tagName, attribs };
      },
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
    exclusiveFilter: (f) => (f.tag === "iframe" && !f.attribs.src) || (f.tag === "img" && !OTHER_SITE.test(f.attribs.src ?? "")),
    textFilter: (text) => (plain ? text.replace(/\r?\n/g, "<br />") : text),
  });
  if (!styled) return { html, blocked, styled };
  // "</" could end the style early
  return { html: `<style>${BASE}${safeCss(css).replace(/<\//g, "<\\/")}</style>${html}`, blocked, styled };
}
