import type { DocBlock } from "./doc-html";
import { TAGS } from "./rich-text";
import { textKind } from "./text-kind";

// The Custom pages guide, once: /help/custom-pages shows it, and "Copy Markdown for AI" gives it to an agent with more
// detail after it. Every example is made up, and the help page runs them through the same code as a real page.

/** A string is a paragraph; `code` and **bold** work inside any text. */
export type Block =
  | string
  | { list: string[] }
  | { steps: string[] }
  | { head: string[]; rows: string[][] }
  /** HTML or Markdown to copy, and with `show`, what it looks like (`sheet` and `doc` stand in for what Google would answer) */
  | { code: string; show?: boolean; sheet?: string; doc?: DocBlock[] };
export type Section = { id: string; title: string; blocks: Block[] };

const SHEET = "https://docs.google.com/spreadsheets/d/e/YOUR-SHEET-ID/pub?gid=0&single=true&output=csv";
const DOC = "https://docs.google.com/document/d/e/YOUR-DOC-ID/pub";

export const INTRO =
  "Custom pages are pages you add to your organization's site: rules, past champions, how to sign up, anything else. Type plain text or Markdown, or paste HTML when you want your own design.";

export const SECTIONS: Section[] = [
  {
    id: "start",
    title: "Add a page",
    blocks: [
      {
        steps: [
          "On your organization's dashboard, open **Pages** and choose **Add a page**.",
          "Give it a title and type or paste what goes on it.",
          "Choose **Preview** to see it as visitors will, then **Save**.",
        ],
      },
      "Your first page adds a menu to the top of your public pages: **Home**, then your pages in the order you set with the arrows. A page can sit under another page. A page's address comes from its first title and never changes, so links to it keep working.",
      "**About** works the same way, but shows on your homepage above the seasons.",
    ],
  },
  {
    id: "text",
    title: "Plain text",
    blocks: ["Just type. Line breaks show as you typed them. Lines that start with `- ` or `1.` become a list, as in Markdown below."],
  },
  {
    id: "markdown",
    title: "Markdown",
    blocks: [
      "Markdown is plain text with a few marks for headings, lists and links. It's the easiest way to make a tidy page, and AI chats write it too. It gets the site's look, in light and dark.",
      {
        code: `# Before you play
Arrive **10 minutes** early.

- Bring a light and a dark shirt
- Fill your water bottle

## Which night?
| Level | Night |
| --- | --- |
| Beginner | Tuesday |
| Advanced | Thursday |

Questions? [Send us a note](mailto:hello@example.com).`,
        show: true,
      },
      {
        head: ["Type", "What you get"],
        rows: [
          ["`# Heading`", "A heading. Use `##` and `###` for smaller ones"],
          ["`**bold**` and `*italic*`", "**Bold** and italic text"],
          ["`- item`", "A bulleted list. Start lines with `1.` for a numbered one, and indent a line to nest it"],
          ["`[words](link)`", "A link"],
          ["`![words](link)`", "A picture, with words that describe it"],
          ["`> words`", "A quote"],
          ["`---`", "A line across the page, with an empty line above it"],
        ],
      },
    ],
  },
  {
    id: "kinds",
    title: "How a page knows which you typed",
    blocks: [
      "You don't choose. The page works it out from what you type, and the editor shows the answer in its top right corner.",
      {
        head: ["Label", "When"],
        rows: [
          ["`</>` HTML", "It has layout tags, such as `<p>`, `<h2>` or `<style>`"],
          ["`M↓` Markdown", "It has Markdown's marks, such as `# Heading`, `- item` or `**bold**`"],
          ["`Aa` Text", "Neither"],
        ],
      },
      "You can put HTML, such as a video or a Google Doc, inside a Markdown page. Give the page at least one `#` heading, and leave an empty line before and after the HTML. Without a `#` heading, a page with layout tags is read as HTML, and Markdown's marks show as you typed them.",
    ],
  },
  {
    id: "html",
    title: "HTML in the site's style",
    blocks: [
      "Use HTML for headings, lists, links and tables. Without a `<style>`, the page gets the site's look, in light and dark.",
      {
        code: `<h2>Before you play</h2>
<ul>
  <li>Arrive <strong>10 minutes</strong> early</li>
  <li>Bring a light and a dark shirt</li>
</ul>
<table>
  <tr><th>Level</th><th>Night</th></tr>
  <tr><td>Beginner</td><td>Tuesday</td></tr>
  <tr><td>Advanced</td><td>Thursday</td></tr>
</table>`,
        show: true,
      },
      "The page's title is already its biggest heading, so start yours at `<h2>`.",
    ],
  },
  {
    id: "design",
    title: "Your own design",
    blocks: [
      "Add a `<style>` and the page keeps your design. It's sealed off: your styles can't change the rest of the site, and the site's styles don't reach your page.",
      {
        code: `<style>
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 12px;
  }
  .card {
    padding: 16px;
    border: 1px solid light-dark(#e5e5e5, #404040);
    border-radius: 12px;
    background: light-dark(#ffffff, #171717);
  }
  .card h3 { margin: 0 0 4px; font-size: 18px; }
  .card p { margin: 0; color: light-dark(#525252, #a3a3a3); }
</style>
<div class="cards">
  <div class="card"><h3>Open gym</h3><p>Mondays, 6 to 8 PM</p></div>
  <div class="card"><h3>Skills night</h3><p>First Friday of the month</p></div>
</div>`,
        show: true,
      },
    ],
  },
  {
    id: "dark",
    title: "Light and dark mode",
    blocks: [
      "Visitors can switch the site between light and dark. In your own design, write each color twice: `light-dark(light color, dark color)`. It follows the site's switch.",
      {
        code: `<style>
  .note {
    padding: 14px 16px;
    border-radius: 10px;
    background: light-dark(#ecfdf5, #064e3b);
    color: light-dark(#065f46, #d1fae5);
  }
</style>
<div class="note">Sign-ups open Monday.</div>`,
        show: true,
      },
      {
        list: [
          "Text with no color set is already right in both.",
          "Don't use `prefers-color-scheme`. It follows the visitor's device, not the site's switch, so the two can disagree.",
          "If you set a background, set the text color too.",
        ],
      },
    ],
  },
  {
    id: "collapse",
    title: "Sections that open and close",
    blocks: [
      "Good for long rules and questions. It works with or without your own design.",
      {
        code: `<details>
  <summary><strong>What if it rains?</strong></summary>
  <p>We decide by 4 PM and message every captain.</p>
</details>
<details>
  <summary><strong>Can I bring a sub?</strong></summary>
  <p>Yes, up to two each match.</p>
</details>`,
        show: true,
      },
    ],
  },
  {
    id: "pictures",
    title: "Pictures",
    blocks: [
      "Use a picture's full `https://` address from another website. RecGames doesn't store pictures for pages. Always describe the picture in `alt`.",
      { code: `<img src="https://example.com/photos/champions.jpg" alt="The Net Gains holding the trophy">` },
      "Add `data-zoom` and visitors can click or tap the picture to see all of it, large, over the whole page. The X, a click anywhere or the Esc key closes it. It works with or without your own design, and for pictures from a Google Sheet.",
      { code: `<img src="https://example.com/photos/champions.jpg" alt="The Net Gains holding the trophy" data-zoom>` },
      'To open a bigger version than the one on the page, give its address: `data-zoom="https://example.com/photos/champions-large.jpg"`. From a sheet, use `data-zoom="{{Large photo}}"`. If that cell is blank, the picture on the page opens.',
      "Pictures stored inside a Google Sheet or Doc don't show. Neither do most Google Photos and Google Drive share links, because they open a web page and not the picture itself.",
    ],
  },
  {
    id: "embeds",
    title: "Videos and Google embeds",
    blocks: [
      "Paste the embed code from the site. YouTube works, and so do Google Docs, Sheets, Slides, Forms, Calendar, Drive and Maps. Embeds from anywhere else are left out.",
      {
        code: `<iframe src="https://www.youtube.com/embed/VIDEO_ID" title="Spring finals"
  style="width:100%; aspect-ratio:16/9; height:auto"></iframe>`,
      },
      "On YouTube, get the code from **Share > Embed**. A normal video link doesn't work as an embed.",
    ],
  },
  {
    id: "sheets",
    title: "Fill a page from a Google Sheet",
    blocks: [
      "Write the HTML for one row, and the page repeats it for every row in your sheet. Change the sheet and the page follows.",
      {
        steps: [
          "Put column names in the sheet's first row.",
          "In Google Sheets, choose **File > Share > Publish to web**. Pick the one tab you need and choose **Publish**.",
          "Paste that link into `data-sheet`, and write `{{Column name}}` where each value goes.",
        ],
      },
      "**Anyone can see everything on a published tab, even columns your page doesn't use.** Never publish a tab with phone numbers, emails or anything private.",
      {
        code: `<style>
  .champs { display: grid; gap: 12px; }
  .champ {
    padding: 16px;
    border: 1px solid light-dark(#e5e5e5, #404040);
    border-radius: 12px;
  }
  .champ h3, .champ p { margin: 0 0 4px; }
  .soon { color: light-dark(#737373, #a3a3a3); }
</style>
<div class="champs">
  <template data-sheet="${SHEET}">
    <article class="champ">
      <h3>{{Season}}</h3>
      <p data-if="Team"><strong>{{Team}}</strong></p>
      <p data-if="Captain">Captain: {{Captain}}</p>
      <p class="soon" data-if-empty="Team">Still playing</p>
    </article>
  </template>
</div>`,
        show: true,
        sheet: "Season,Team,Captain\nSpring,,\nWinter,Net Gains,Robin Vale\nFall,Sand Witches,-\n",
      },
      {
        head: ["Write", "What it does"],
        rows: [
          ["`{{Column}}`", "Puts in that row's value, in text or in an attribute like `src` or `title`"],
          ['`data-if="Column"`', "Shows the element only when the cell is filled in"],
          ['`data-if-empty="Column"`', "Shows the element only when the cell is blank"],
          ["A cell with only `-`", 'Means "not available": both kinds of element are left out'],
        ],
      },
      {
        list: [
          "Spell and capitalize column names exactly as they are in the sheet.",
          "Rows show in the sheet's order. Empty rows are skipped, and a page shows the first 1,000.",
          "Values always show as text, so HTML typed in a cell isn't used.",
          "For a video column, put only the video's ID in the sheet and use `https://www.youtube.com/embed/{{Video}}`.",
        ],
      },
    ],
  },
  {
    id: "docs",
    title: "Show a Google Doc",
    blocks: [
      "Keep your rules in a Google Doc and show its text in your page's design. In Google Docs, choose **File > Share > Publish to web**, then paste the link into `data-doc`.",
      {
        code: `<style>
  h2 { font-size: 22px; }
  summary { padding: 8px 0; cursor: pointer; }
</style>
<div data-doc="${DOC}" data-collapse="h3"></div>`,
        show: true,
        doc: [
          { tag: "h2", html: "<h2>House rules</h2>" },
          { tag: "h3", html: "<h3>Substitutes</h3>" },
          { tag: "ul", html: "<ul><li>Up to <strong>two</strong> each match</li><li>Tell the ref first</li></ul>" },
          { tag: "h3", html: "<h3>Late teams</h3>" },
          { tag: "p", html: "<p>A match can start ten minutes late.</p>" },
        ],
      },
      {
        list: [
          "Headings, bold, italic, links, lists and simple tables come through. Google's fonts, colors and pictures don't.",
          "Headings move down one level: **Heading 1** in Google Docs is `<h2>` here, and **Heading 2** is `<h3>`.",
          '`data-collapse="h3"` is optional. It makes each `<h3>` open and close what\'s under it.',
          "Only real headings count. Bold text that looks like a heading doesn't, so pick **Heading 2** from the style menu in Google Docs.",
        ],
      },
    ],
  },
  {
    id: "updates",
    title: "When changes show up",
    blocks: [
      {
        list: [
          "What you save on RecGames shows right away.",
          "Changes in a Google Sheet or Doc take about 5 minutes. After that, the first visitor may still see the old copy, and the next one sees the new one. Google can take a few minutes of its own too.",
          "Can't wait? On your dashboard, open **Pages** and choose **Refresh now** at the top. It gets the latest from Google for all your pages and shows when they were last updated. It works about once every 30 seconds.",
          "**Preview** always asks Google for the latest.",
          'If Google is down, visitors keep seeing the last good copy. If you stop publishing the sheet or Doc, its content comes off your page and visitors see "Couldn\'t load this data" or "this content" in its place.',
        ],
      },
    ],
  },
  {
    id: "limits",
    title: "What isn't allowed",
    blocks: [
      {
        list: [
          "Scripts, forms, buttons and text boxes. To collect answers, embed a Google Form.",
          "Embeds from sites other than YouTube and Google.",
          "Pictures from RecGames itself, or from an `http://` address.",
          "Links that jump to another part of the same page. Every link opens in a new tab.",
          "More than 100,000 characters, 10 Google Sheets or 10 Google Docs on one page.",
        ],
      },
      "Anything that isn't allowed is left out, and the rest of the page still shows.",
    ],
  },
  {
    id: "problems",
    title: "Fix a problem",
    blocks: [
      "**Preview** says what's wrong with a sheet, Doc or embed. The usual ones:",
      {
        head: ["What you see", "What to do"],
        rows: [
          [
            '"Couldn\'t load this data" or "this content"',
            "Check that it's still published, and that you pasted the **Publish to web** link and not the one from your address bar",
          ],
          ["A value is missing", "Check the column name's spelling and capitals"],
          ["A picture is missing", "Open its address in a new tab. It should show only the picture, and start with `https://`"],
          ["An embed is missing", "Use the site's embed code, not the link to its page"],
          ["Text is hard to read in dark mode", "Use `light-dark()` for your colors"],
          ["Nothing collapses in a Doc", "Use real headings in Google Docs, not bold text"],
        ],
      },
    ],
  },
];

/** What an agent needs on top of the guide to build something good. People don't see this on the page. */
const FOR_AGENTS = `# Build a custom page for RecGames

You are helping a rec sports league organizer build a page for their public RecGames site. They will paste your answer into a text box and check it with Preview. They may not know HTML.

## How to answer

- Ask first if you're missing something that matters: what the page is for, its text, links to published Google Sheets or Docs, the exact column names, and any colors they want. Ask everything at once, and briefly.
- Never invent league facts, names, dates, prices or links. Use an obvious placeholder such as \`YOUR-SHEET-ID\`, and list every placeholder after the code.
- Give the whole page as one block, ready to paste: HTML for anything designed or filled from a Google Sheet, or Markdown when they only want simple text (see "Markdown" below). The rest of this is about HTML. Not a full document: no \`<!DOCTYPE>\`, \`<html>\`, \`<head>\` or \`<body>\`, and no Markdown inside it.
- When you change a page, give the whole page again, not only the part that changed.
- After the code, say in a sentence or two what they need to fill in or do. Suggest checking Preview in light and dark, and on a phone.
- Never help publish players' contact details. A published Google Sheet tab is public, including columns the page doesn't use.
- If they want something that isn't possible here (scripts, forms, live scores), say so and offer the closest thing that works.

## Where the page lives

- The site shows the page's title above your HTML as its \`<h1>\`. Don't repeat it. Start at \`<h2>\` and don't skip levels.
- The space is up to about 860px wide on a custom page and 640px in the homepage's About block. On phones it can be about 290px.
- The league's logo is washed out behind the page. Leave the page's own background transparent. Cards can have a background.
- Schedules, standings, scores and teams already have pages on RecGames. Link to them instead of copying them.

## Markdown

- GitHub's Markdown: headings, bold, italic, strikethrough, links, pictures, nested lists, tables, quotes and code. One line break shows as a line break. Checkboxes and footnotes don't work.
- A page is read as HTML once it has a layout tag (\`p\`, \`div\`, \`br\`, \`h2\`, \`table\`, \`details\`, \`style\`, \`template\` and so on), unless a line starts with a \`#\` heading. So never use Markdown marks in an HTML page, and never start a line of an HTML page's text with \`# \`.
- To put HTML in a Markdown page, use at least one \`#\` heading, put empty lines around the HTML and none inside it, and don't indent it by 4 spaces or more.
- If there's a \`#\` heading, every heading moves down one level, since the page's title is already the \`<h1>\`. Colors and columns need HTML.

## Two modes in HTML

1. **No \`<style>\`**: the site styles plain tags for both themes. \`class\` and \`id\` are removed, but \`style="…"\` attributes work. Best for text, lists and simple tables. If the text has none of the tags that break lines (paragraphs, headings, lists and so on), line breaks show as typed.
2. **With a \`<style>\`**: the HTML goes into a shadow root with your CSS. Best for anything designed. The site's CSS doesn't apply there, so you start from the browser's defaults, plus \`img, iframe { max-width: 100% }\`, \`iframe { width: 100%; border: 0 }\` and a green link color. The site's font and text color still carry over.

## Allowed HTML

- Tags: ${TAGS.map((t) => `\`${t}\``).join(", ")}, and \`style\`. \`h1\` works only next to a \`<style>\`. Any other tag is removed and its text usually stays. \`svg\`, \`picture\`, \`video\`, \`audio\`, \`canvas\`, \`button\`, \`input\`, \`form\` and \`script\` don't work.
- Attributes on any tag: \`style\`, \`title\`, \`role\`, \`aria-*\`, and with a \`<style>\` also \`class\` and \`id\`. Per tag: \`a\` href; \`img\` src, alt, width, height, data-zoom; \`iframe\` src, title, height; \`details\` open, name; \`ol\` start, type; \`th\`/\`td\` colspan, rowspan; \`th\` scope; \`col\` span. Others, any other \`data-*\` and \`on…\` included, are removed. \`data-sheet\`, \`data-if\`, \`data-if-empty\`, \`data-doc\` and \`data-collapse\` are read first, then removed: don't use them in CSS selectors.
- Links: \`https\`, \`http\`, \`mailto\` and \`tel\`. They always open in a new tab. \`#section\` links don't work, so don't make a table of contents with links: use \`<details>\` for long pages.
- Images: \`https\` addresses on other sites only. They load lazily. Add \`data-zoom\` to a photo that is small or cropped, such as a team photo on a card, to let visitors open it large and whole over the page. \`data-zoom="https://…"\` opens a larger version. The picture becomes a button named by its \`alt\`, so always write one, and don't put it inside a link or a \`<summary>\`.
- Iframes: only \`https://www.youtube.com/embed/…\`, \`https://www.youtube-nocookie.com/embed/…\`, \`docs.google.com\`, \`calendar.google.com\`, \`drive.google.com\` and \`https://www.google.com/maps/embed…\`. Height is 600 unless \`height\` or CSS sets it. Give each one a \`title\`. For video, use CSS \`aspect-ratio: 16 / 9; height: auto\`. Google Docs and Sheets embeds are made for a white background: add \`background: #fff\`.

## CSS that works, and CSS that doesn't

- Flexbox, grid, media queries, container queries (set \`container-type\` on your own wrapper), nesting, custom properties, \`:hover\`, \`:focus-visible\`, \`details[open]\`, transitions and \`@keyframes\` all work.
- \`body\`, \`html\` and \`:root\` don't match anything. Put page-wide rules and custom properties on \`:host\` or on your own wrapper.
- \`@import\` and \`@font-face\` don't work, so no web fonts. Leave \`font-family\` alone to match the site, or use system fonts.
- \`url()\` works only with \`https://\` and \`data:image/\` addresses. \`image-set()\`, \`image()\` and \`src()\` are blocked.
- \`position: fixed\` stays inside the page's own box, so floating bars and full-screen effects don't work. To open a photo large, use \`data-zoom\`, not \`<details>\`. Anything outside the box is cut off, and wide content scrolls sideways.
- No JavaScript. For interaction use \`<details>\` (give several the same \`name\` so only one opens at a time), \`:hover\` and \`:focus-within\`. Never hide something behind hover alone: phones don't have it.

## Light and dark

- The site has its own light/dark switch, and it sets \`color-scheme\`. Use \`light-dark(LIGHT, DARK)\` for every color you set: text, backgrounds, borders and shadows.
- Don't use \`@media (prefers-color-scheme: dark)\` or a \`.dark\` class. The first follows the device and not the switch, and the second can't be seen from inside the page.
- The site's page background is \`#ffffff\` in light and \`#0a0a0a\` in dark. Its text is \`#171717\` and \`#ededed\`, and carries over unless you change it.
- Define the colors once and reuse them. These match the site:

\`\`\`css
:host {
  --card: light-dark(#ffffff, #171717);
  --line: light-dark(#e5e5e5, #404040);
  --muted: light-dark(#525252, #a3a3a3);
  --accent: light-dark(#047857, #34d399);
  --accent-soft: light-dark(#ecfdf5, #064e3b);
}
\`\`\`

- Keep contrast at 4.5:1 or better for text in both themes. White text on a color needs a dark enough color in both.
- A dark logo or picture with a transparent background disappears in dark mode. Put it on its own light background.

## Good design here

- Design for a phone first, then let it widen. Prefer \`grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr))\` to fixed columns. No fixed widths over 280px.
- Body text 16px, line height about 1.5. Few sizes, few colors, plenty of space. Match the site: rounded corners of 8 to 12px, thin borders, no heavy shadows or gradients unless they ask.
- Browsers add margins to headings, paragraphs and lists. Set them yourself so the spacing is even.
- Images: \`width: 100%\`, a fixed \`aspect-ratio\` and \`object-fit: cover\` keep cards even. Write real \`alt\` text. In a sheet, build it from columns, such as \`alt="{{Season}} champions"\`.
- Put a wide table in \`<div style="overflow-x: auto">\`. Use \`<th scope="col">\` for its headings.
- Long rules: a heading per topic, or \`<details>\` for each one, with the most needed one \`open\`.
- Make clickable things at least 44px tall, and keep focus outlines.
- If you animate, turn it off in \`@media (prefers-reduced-motion: reduce)\`.

## Google Sheets, exactly

- \`<template data-sheet="LINK">…</template>\` is replaced on the server by its contents, once per row. Any wrapper such as a grid goes outside it. The \`<style>\` goes outside it too. Templates can't go inside each other.
- The link must look like \`https://docs.google.com/spreadsheets/d/e/…/pub…\` or \`…/pubhtml…\`. The address bar's \`/edit\` link and "Share" links don't work. \`gid\` picks the tab.
- \`{{Column}}\` must match the header exactly, capitals included. It works in text and in attribute values, not in tag names or inside \`<style>\`. Values are escaped. There are no formulas, filters, sorting, dates or defaults: do that in the sheet, for example in a second tab with \`=SORT(…)\` or \`=FILTER(…)\`, and publish that tab.
- \`data-if\` and \`data-if-empty\` work on any element, the outermost one included, and take one column each. An element can have one of each.
- A cell of only \`-\` leaves out both kinds, but \`{{Column}}\` still prints the \`-\`. Put the value inside an element with \`data-if\` to hide it.
- Always give images, links and iframes a \`data-if\` for their column, so a blank cell doesn't leave an empty frame.
- Show the first or newest row differently with CSS, such as \`.card:first-child\`.
- At most 1,000 rows, 10 sheets on a page and 1 MB a sheet. A big template with many rows is cut short, so keep the repeated HTML small.

## Google Docs, exactly

- The Doc's content goes inside the element with \`data-doc\`, on the server. Style it through that element, for example \`.rules h3\`. Keep the element itself empty.
- The link must look like \`https://docs.google.com/document/d/…/pub\`, from File > Share > Publish to web.
- What arrives: \`h2\` to \`h6\`, \`p\`, \`ul\`, \`ol\`, \`li\`, \`strong\`, \`em\`, \`a\`, \`br\` and tables, with no classes. Lists are truly nested.
- \`data-collapse="h3"\` gives \`<details><summary><h3>…</h3></summary>…</details>\`, each ending at the next heading as big or bigger. Any level from \`h2\` to \`h6\` works.

## A starting point

\`\`\`html
<style>
  :host {
    --card: light-dark(#ffffff, #171717);
    --line: light-dark(#e5e5e5, #404040);
    --muted: light-dark(#525252, #a3a3a3);
    --accent: light-dark(#047857, #34d399);
  }
  .page { line-height: 1.5; }
  .page h2 { margin: 32px 0 12px; font-size: 22px; line-height: 1.3; }
  .page h2:first-child { margin-top: 0; }
  .page p { margin: 0 0 12px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr)); gap: 12px; }
  .card { padding: 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--card); }
  .card h3 { margin: 0 0 4px; font-size: 18px; }
  .card p { margin: 0; color: var(--muted); }
  a { color: var(--accent); }
</style>
<div class="page">
  <h2>Section title</h2>
  <p>A short introduction.</p>
  <div class="grid">
    <div class="card"><h3>First</h3><p>Details</p></div>
    <div class="card"><h3>Second</h3><p>Details</p></div>
  </div>
</div>
\`\`\`

## Check before you answer

1. Only allowed tags, attributes and addresses.
2. Every color set with \`light-dark()\`, and readable in both.
3. Nothing wider than a 290px phone, except inside its own scrolling box.
4. Headings start at \`h2\`; every image has \`alt\` and every iframe a \`title\`.
5. Column names exactly as given, and \`data-if\` around anything that may be blank.
6. No made-up facts, and every placeholder listed.`;

const fence = (code: string, lang: string) => `\`\`\`${lang}\n${code.trim()}\n\`\`\``;

function blockMarkdown(b: Block): string {
  if (typeof b === "string") return b;
  if ("list" in b) return b.list.map((t) => `- ${t}`).join("\n");
  if ("steps" in b) return b.steps.map((t, i) => `${i + 1}. ${t}`).join("\n");
  if ("head" in b) return [b.head, b.head.map(() => "---"), ...b.rows].map((r) => `| ${r.join(" | ")} |`).join("\n");
  return b.sheet
    ? `With this sheet:\n\n${fence(b.sheet, "csv")}\n\n${fence(b.code, "html")}`
    : fence(b.code, textKind(b.code) === "markdown" ? "markdown" : "html");
}

/** Everything an agent needs to build a page: its instructions, then the guide people read. */
export function agentMarkdown(): string {
  const guide = SECTIONS.map((s) => `## ${s.title}\n\n${s.blocks.map(blockMarkdown).join("\n\n")}`).join("\n\n");
  return `${FOR_AGENTS}\n\n# The guide the organizer sees\n\n${INTRO}\n\n${guide}\n`;
}
