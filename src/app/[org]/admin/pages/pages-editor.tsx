"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { AddButton, TrashButton } from "@/components/autosave";
import { Card } from "@/components/ui";
import type { OrgPage } from "@/lib/types";
import { deletePage, reorderPages, saveAbout, savePage } from "./actions";
import { TextEditor } from "./text-editor";

/** The About block, and the organization's pages in menu order, each edited in a pop-out. */
export function PagesEditor({ orgId, orgSlug, about, pages }: { orgId: string; orgSlug: string; about: string; pages: OrgPage[] }) {
  const [editing, setEditing] = useState<"about" | "new" | OrgPage | null>(null);
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const top = pages.filter((p) => !p.parent_id);
  const under = (id: string) => pages.filter((p) => p.parent_id === id);

  const run = (action: () => Promise<{ error?: string }>) =>
    start(async () => {
      try {
        setError((await action()).error ?? "");
      } catch {
        setError("Couldn't reach the server. Check your connection and try again.");
      }
    });
  function move(list: OrgPage[], i: number, by: -1 | 1) {
    const next = [...list];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    const order = list === top ? next : top;
    run(() =>
      reorderPages(
        orgId,
        order.flatMap((p) => [p, ...(next[0].parent_id === p.id ? next : under(p.id))]).map((p) => p.id),
      ),
    );
  }

  const edit = "rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:border-emerald-500 dark:border-neutral-700";
  const arrow =
    "rounded-md px-2 py-1 text-neutral-500 hover:bg-neutral-100 disabled:opacity-30 disabled:hover:bg-transparent dark:hover:bg-neutral-800";
  const row = (p: OrgPage, i: number, list: OrgPage[]) => (
    <div className="flex items-center gap-1 py-2">
      <Link href={`/${orgSlug}/pages/${p.slug}`} className="min-w-0 flex-1 truncate font-medium hover:underline">
        {p.title}
      </Link>
      {list.length > 1 && (
        <>
          <button type="button" aria-label={`Move ${p.title} up`} disabled={busy || !i} onClick={() => move(list, i, -1)} className={arrow}>
            ↑
          </button>
          <button
            type="button"
            aria-label={`Move ${p.title} down`}
            disabled={busy || i === list.length - 1}
            onClick={() => move(list, i, 1)}
            className={arrow}
          >
            ↓
          </button>
        </>
      )}
      <button type="button" aria-label={`Edit ${p.title}`} onClick={() => setEditing(p)} className={edit}>
        Edit
      </button>
      <TrashButton
        label={`Delete ${p.title}`}
        onClick={() => {
          if (confirm(`Delete "${p.title}"? What's written on it is gone for good.`)) run(() => deletePage(orgId, p.id));
        }}
      />
    </div>
  );
  const page = editing && typeof editing === "object" ? editing : null;

  return (
    <>
      <Card title="About">
        <div className="flex items-start justify-between gap-3">
          <p className="text-sm text-neutral-500">
            {about.trim()
              ? "Shows on your homepage, above the seasons."
              : "Tell people about your organization. It shows on your homepage, above the seasons."}
          </p>
          <button type="button" aria-label="Edit About" onClick={() => setEditing("about")} className={edit}>
            Edit
          </button>
        </div>
      </Card>
      <Card title="Pages">
        <p className="text-sm text-neutral-500">
          Rules, past champions, anything else. They get a menu across the top of your public pages, in this order.{" "}
          <Link href="/help/custom-pages" className="font-medium text-emerald-700 hover:underline dark:text-emerald-400">
            What pages can do
          </Link>
        </p>
        {top.length > 0 && (
          <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {top.map((p, i) => (
              <li key={p.id}>
                {row(p, i, top)}
                {under(p.id).length > 0 && (
                  <ul className="ml-3 border-l border-neutral-200 pl-3 dark:border-neutral-800">
                    {under(p.id).map((c, j, list) => (
                      <li key={c.id}>{row(c, j, list)}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
        <AddButton onClick={() => setEditing("new")}>Add a page</AddButton>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
      </Card>
      {editing === "about" ? (
        <TextEditor orgId={orgId} heading="About" text={about} onSave={(v) => saveAbout(orgId, v.body)} onClose={() => setEditing(null)} />
      ) : (
        editing && (
          <TextEditor
            orgId={orgId}
            heading={page ? "Edit page" : "New page"}
            title={page?.title ?? ""}
            text={page?.body ?? ""}
            parentId={page?.parent_id ?? ""}
            parents={page && under(page.id).length ? [] : top.filter((p) => p.id !== page?.id)}
            onSave={(v) => savePage(orgId, page?.id ?? null, v)}
            onClose={() => setEditing(null)}
          />
        )
      )}
    </>
  );
}
