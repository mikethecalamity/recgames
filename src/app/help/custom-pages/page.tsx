import type { ReactNode } from "react";
import { CopyButton } from "@/components/copy-button";
import { CopyIcon } from "@/components/copy-icon";
import { legalLink } from "@/components/legal";
import { RichHtml } from "@/components/rich-html";
import { Page } from "@/components/ui";
import { agentMarkdown, INTRO, SECTIONS, type Block } from "@/lib/custom-pages-guide";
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
      <nav aria-label="On this page" className="rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
        <p className="mb-2 text-sm font-semibold">On this page</p>
        <ul className="grid gap-x-6 text-sm sm:grid-cols-2">
          {SECTIONS.map((s) => (
            <li key={s.id}>
              <a href={`#${s.id}`} className={`block py-1.5 ${legalLink}`}>
                {s.title}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      {SECTIONS.map((s) => (
        <section key={s.id} id={s.id} className="scroll-mt-6 space-y-3 border-t border-neutral-200 pt-6 dark:border-neutral-800">
          <h2 className="text-xl font-semibold">{s.title}</h2>
          {s.blocks.map((b, i) => (
            <GuideBlock key={i} block={b} />
          ))}
        </section>
      ))}
    </Page>
  );
}

/** `code` and **bold** inside a line of the guide */
function inline(text: string): ReactNode[] {
  return text.split(/(`[^`]+`|\*\*.+?\*\*)/).map((part, i) => {
    if (part.startsWith("`"))
      return (
        <code key={i} className="rounded bg-neutral-100 px-1 py-0.5 text-[0.9em] break-words dark:bg-neutral-800">
          {part.slice(1, -1)}
        </code>
      );
    return part.startsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : part;
  });
}

function GuideTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
      <table className="w-full text-left text-sm">
        <thead className="bg-neutral-50 dark:bg-neutral-900">
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className="px-3 py-2 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className="px-3 py-2 align-top">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function GuideBlock({ block: b }: { block: Block }) {
  if (typeof b === "string") return <p>{inline(b)}</p>;
  if ("head" in b) return <GuideTable head={b.head} rows={b.rows.map((r) => r.map(inline))} />;
  if ("code" in b) return <Example {...b} />;
  const List = "steps" in b ? "ol" : "ul";
  return (
    <List className={`space-y-1.5 pl-6 ${List === "ol" ? "list-decimal" : "list-disc"}`}>
      {("steps" in b ? b.steps : b.list).map((t) => (
        <li key={t}>{inline(t)}</li>
      ))}
    </List>
  );
}

const label = "text-xs font-semibold tracking-wide text-neutral-500 uppercase";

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
          <p className={label}>The sheet</p>
          <GuideTable head={head} rows={rows} />
        </>
      )}
      <div className="overflow-hidden rounded-lg border border-neutral-200 dark:border-neutral-800">
        <div className="flex items-center justify-between border-b border-neutral-200 bg-neutral-50 py-1 pr-1 pl-3 dark:border-neutral-800 dark:bg-neutral-900">
          <span className={label}>{kind}</span>
          <CopyIcon text={code} label={`Copy this ${kind}`} />
        </div>
        {/* Scrolls sideways, so it takes the keyboard too */}
        <pre tabIndex={0} className="overflow-x-auto p-3 text-xs leading-relaxed">
          <code>{code}</code>
        </pre>
      </div>
      {show && (
        <>
          <p className={label}>What it looks like</p>
          <div className="rounded-lg border border-dashed border-neutral-300 p-4 dark:border-neutral-700">
            <RichHtml html={html} styled={styled} />
          </div>
        </>
      )}
    </div>
  );
}
