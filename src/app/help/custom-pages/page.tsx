import { CopyButton } from "@/components/copy-button";
import { RichHtml } from "@/components/rich-html";
import { Page } from "@/components/ui";
import { agentMarkdown, INTRO, SECTIONS, type Block } from "@/lib/custom-pages-guide";
import { CodeBox, GuideSections, GuideTable, guideLabel } from "../guide";
import { fillDocs } from "@/lib/doc-html";
import { parseCsv } from "@/lib/csv";
import { markdownToHtml } from "@/lib/markdown";
import { textKind } from "@/lib/text-kind";
import { richText } from "@/lib/rich-text";
import { pageMeta } from "@/lib/seo";
import { fillSheets } from "@/lib/sheet-html";

export const metadata = {
  title: "Custom pages",
  ...pageMeta(
    "/help/custom-pages",
    "Add your own pages to your league's site: text, Markdown, HTML, light and dark mode, Google Sheets and Google Docs.",
  ),
};

/** The guide to custom pages; its button copies the same guide, with more detail, for an AI. */
export default function CustomPagesHelp() {
  return (
    <Page
      title="Custom pages"
      back={{ href: "/help", label: "Help" }}
      actions={<CopyButton text={agentMarkdown()}>Copy Markdown for AI</CopyButton>}
    >
      <p className="text-neutral-600 dark:text-neutral-400">{INTRO}</p>
      <p className="rounded-xl border border-emerald-600/40 bg-emerald-50 p-4 text-sm dark:bg-emerald-950/40">
        <strong>Not a coder?</strong> Choose <strong>Copy Markdown for AI</strong>, paste it into an AI chat like Claude or ChatGPT, and say
        what page you want. It gives you a page to paste in.
      </p>
      <GuideSections sections={SECTIONS} block={(b) => <Example {...b} />} />
    </Page>
  );
}

/** Code to copy, then what it looks like, made by the same code as a real page */
async function Example({ code, show, sheet, doc }: Extract<Block, { code: string }>) {
  const docs = await fillDocs(markdownToHtml(code), async () => doc ?? null);
  const { html, styled } = richText((await fillSheets(docs.source, async () => sheet ?? null)).source);
  const kind = textKind(code) === "markdown" ? "Markdown" : "HTML";
  const [head, ...rows] = parseCsv(sheet ?? "");
  return (
    <div className="space-y-3">
      {sheet && (
        <>
          <p className={guideLabel}>The sheet</p>
          <GuideTable head={head} rows={rows} />
        </>
      )}
      <CodeBox kind={kind} code={code} />
      {show && (
        <>
          <p className={guideLabel}>What it looks like</p>
          <div className="rounded-lg border border-dashed border-neutral-300 p-4 dark:border-neutral-700">
            <RichHtml html={html} styled={styled} />
          </div>
        </>
      )}
    </div>
  );
}
