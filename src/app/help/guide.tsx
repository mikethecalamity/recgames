import { Fragment, type ReactNode } from "react";
import { CopyIcon } from "@/components/copy-icon";
import { legalLink } from "@/components/legal";

// What the help guides share: their contents, sections, tables, lists and boxes of text to copy

type Words = string | { list: string[] } | { steps: string[] } | { head: string[]; rows: string[][] };

/** The contents, then each section. `block` draws what only that guide has. */
export function GuideSections<B extends object>({
  sections,
  block,
}: {
  sections: { id: string; title: string; blocks: (Words | B)[] }[];
  block: (b: B) => ReactNode;
}) {
  return (
    <>
      <nav aria-label="On this page" className="rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
        <p className="mb-2 text-sm font-semibold">On this page</p>
        <ul className="grid gap-x-6 text-sm sm:grid-cols-2">
          {sections.map((s) => (
            <li key={s.id}>
              <a href={`#${s.id}`} className={`block py-1.5 ${legalLink}`}>
                {s.title}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      {sections.map((s) => (
        <section key={s.id} id={s.id} className="scroll-mt-6 space-y-3 border-t border-neutral-200 pt-6 dark:border-neutral-800">
          <h2 className="text-xl font-semibold">{s.title}</h2>
          {s.blocks.map((b, i) => (
            <Fragment key={i}>
              {typeof b === "string" || "list" in b || "steps" in b || "head" in b ? <GuideWords words={b as Words} /> : block(b)}
            </Fragment>
          ))}
        </section>
      ))}
    </>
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

export function GuideTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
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

function GuideWords({ words: b }: { words: Words }) {
  if (typeof b === "string") return <p>{inline(b)}</p>;
  if ("head" in b) return <GuideTable head={b.head} rows={b.rows.map((r) => r.map(inline))} />;
  const List = "steps" in b ? "ol" : "ul";
  return (
    <List className={`space-y-1.5 pl-6 ${List === "ol" ? "list-decimal" : "list-disc"}`}>
      {("steps" in b ? b.steps : b.list).map((t) => (
        <li key={t}>{inline(t)}</li>
      ))}
    </List>
  );
}

export const guideLabel = "text-xs font-semibold text-neutral-500";

/** Text to copy, under its kind */
export function CodeBox({ kind, code, wrap = false }: { kind: string; code: string; wrap?: boolean }) {
  return (
    <div className="overflow-hidden rounded-lg border border-neutral-200 dark:border-neutral-800">
      <div className="flex items-center justify-between border-b border-neutral-200 bg-neutral-50 py-1 pr-1 pl-3 dark:border-neutral-800 dark:bg-neutral-900">
        <span className={guideLabel}>{kind}</span>
        <CopyIcon text={code} label={`Copy this ${kind}`} />
      </div>
      {/* Scrolls sideways, so it takes the keyboard too */}
      <pre tabIndex={0} className={`overflow-x-auto p-3 text-xs leading-relaxed ${wrap ? "break-words whitespace-pre-wrap" : ""}`}>
        <code>{code}</code>
      </pre>
    </div>
  );
}
