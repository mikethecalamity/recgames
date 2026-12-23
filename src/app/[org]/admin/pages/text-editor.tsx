"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { inputClass } from "@/components/autosave";
import { RichHtml } from "@/components/rich-html";
import { Field, Input, Select } from "@/components/ui";
import { MAX_PAGE_TEXT, MAX_PAGE_TITLE } from "@/lib/org-pages";
import { textKind } from "@/lib/text-kind";
import { previewText } from "./actions";

type Values = { title: string; body: string; parentId: string | null };
const KINDS = { html: ["</>", "HTML"], markdown: ["M↓", "Markdown"], text: ["Aa", "Text"] } as const;
const OFFLINE = "Couldn't reach the server. Check your connection and try again.";

/**
 * A pop-out for a block of text, Markdown or HTML, like GitHub's: Write and Preview on top, Cancel and Save at the bottom.
 * With a `title` it edits a page: its title and the page it sits under too.
 */
export function TextEditor({
  orgId,
  heading,
  title,
  text,
  parentId = "",
  parents = [],
  onSave,
  onClose,
}: {
  orgId: string;
  heading: string;
  title?: string;
  text: string;
  parentId?: string;
  parents?: { id: string; title: string }[];
  onSave: (v: Values) => Promise<{ error?: string }>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(title ?? "");
  const [body, setBody] = useState(text);
  const [parent, setParent] = useState(parentId);
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof previewText>> | null>(null);
  const [error, setError] = useState("");
  const [saving, start] = useTransition();
  const changed = name !== (title ?? "") || body !== text || parent !== parentId;

  useEffect(() => dialog.current?.showModal(), []);

  const close = () => {
    if (!saving && (!changed || confirm("Close without saving your changes?"))) onClose();
  };
  async function show() {
    setTab("preview");
    setPreview(null);
    setPreview(await previewText(orgId, body).catch(() => ({ error: OFFLINE })));
  }
  function save(e: React.FormEvent) {
    e.preventDefault();
    if (title !== undefined && !name.trim()) return setError("Give the page a title.");
    start(async () => {
      try {
        const r = await onSave({ title: name, body, parentId: parent || null });
        if (r.error) setError(r.error);
        else onClose();
      } catch {
        setError(OFFLINE);
      }
    });
  }

  const tabClass = (on: boolean) =>
    `rounded-md px-4 py-1.5 text-sm font-medium ${on ? "bg-emerald-600 text-white" : "text-neutral-600 dark:text-neutral-300"}`;
  const box = "h-[45dvh] w-full";
  const [symbol, kind] = KINDS[textKind(body)];
  return (
    <dialog
      ref={dialog}
      aria-label={heading}
      onCancel={(e) => {
        e.preventDefault(); // Escape and Android's Back ask first
        close();
      }}
      className="m-auto max-h-[95dvh] w-[min(48rem,calc(100vw-1.5rem))] overflow-y-auto rounded-xl border border-neutral-200 bg-background p-4 text-foreground backdrop:bg-black/50 dark:border-neutral-800"
    >
      <form onSubmit={save} className="space-y-4">
        <h2 className="text-lg font-semibold">{heading}</h2>
        {title !== undefined && (
          <Field label="Title">
            <Input value={name} maxLength={MAX_PAGE_TITLE} onChange={(e) => setName(e.target.value)} />
          </Field>
        )}
        {parents.length > 0 && (
          <Field label="In the menu">
            <Select value={parent} onChange={(e) => setParent(e.target.value)}>
              <option value="">On its own</option>
              {parents.map((p) => (
                <option key={p.id} value={p.id}>
                  Under {p.title}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div role="tablist" aria-label="Write or preview" className="inline-flex rounded-lg bg-neutral-100 p-1 dark:bg-neutral-800">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "write"}
                onClick={() => setTab("write")}
                className={tabClass(tab === "write")}
              >
                Write
              </button>
              <button type="button" role="tab" aria-selected={tab === "preview"} onClick={show} className={tabClass(tab === "preview")}>
                Preview
              </button>
            </div>
            {/* Worked out from what's typed, as the page itself does */}
            {body.trim() && (
              <span title={`This is read as ${kind}`} className="flex items-center gap-1.5 text-xs text-neutral-500">
                <span aria-hidden className="rounded border border-current px-1 font-mono font-semibold">
                  {symbol}
                </span>
                {kind}
              </span>
            )}
          </div>
          {tab === "write" ? (
            <>
              <textarea
                aria-label="Text, Markdown or HTML"
                value={body}
                maxLength={MAX_PAGE_TEXT}
                onChange={(e) => setBody(e.target.value)}
                className={`${inputClass} ${box}`}
              />
              <p className="text-xs text-neutral-500">
                Type text, or paste Markdown or HTML. To show a YouTube video, Google Doc or Google Sheet, paste its embed code.{" "}
                <a href="/help/custom-pages" target="_blank" className="font-medium text-emerald-700 hover:underline dark:text-emerald-400">
                  See everything a page can do
                </a>
              </p>
            </>
          ) : (
            <div className={`${box} overflow-y-auto rounded-lg border border-neutral-300 p-3 dark:border-neutral-700`}>
              {!preview ? (
                <p className="text-sm text-neutral-500">Loading…</p>
              ) : "error" in preview ? (
                <p className="text-sm text-red-600">{preview.error}</p>
              ) : (
                <>
                  {preview.blocked && (
                    <p className="mb-3 text-sm text-amber-700 dark:text-amber-400">
                      An embed was left out. Only YouTube and Google embeds work.
                    </p>
                  )}
                  {preview.problems.map((p) => (
                    <p key={p} className="mb-3 text-sm text-amber-700 dark:text-amber-400">
                      {p}
                    </p>
                  ))}
                  {preview.html ? <RichHtml {...preview} /> : <p className="text-sm text-neutral-500">Nothing to show yet.</p>}
                </>
              )}
            </div>
          )}
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={close}
            className="min-h-11 rounded-lg px-4 text-sm font-medium text-neutral-600 hover:bg-neutral-100 disabled:opacity-50 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-11 rounded-lg bg-emerald-600 px-5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
