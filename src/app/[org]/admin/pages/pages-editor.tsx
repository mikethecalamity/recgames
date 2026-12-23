"use client";

import { arrayMove } from "@dnd-kit/sortable";
import Link from "next/link";
import { useState, useTransition } from "react";
import { AddButton, TrashButton } from "@/components/autosave";
import { SortableItem, SortableList, useReordered } from "@/components/sortable";
import { Card } from "@/components/ui";
import type { OrgPage } from "@/lib/types";
import { deletePage, reorderPages, saveAbout, savePage } from "./actions";
import { TextEditor } from "./text-editor";

/** The About block, and the organization's pages in menu order, each edited in a pop-out. */
export function PagesEditor({ orgId, orgSlug, about, pages: saved }: { orgId: string; orgSlug: string; about: string; pages: OrgPage[] }) {
  const [editing, setEditing] = useState<"about" | "new" | OrgPage | null>(null);
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const [pages, show] = useReordered(saved);
  const top = pages.filter((p) => !p.parent_id);
  const under = (id: string) => pages.filter((p) => p.parent_id === id);

  const run = (action: () => Promise<{ error?: string }>) =>
    start(async () => {
      let failed = "";
      try {
        failed = (await action()).error ?? "";
      } catch {
        failed = "Couldn't reach the server. Check your connection and try again.";
      }
      setError(failed);
      if (failed) show(null);
    });
  /** One level's pages (the top ones, or those under a page) in a new order; the rest stay. */
  function reorder(level: string[]) {
    const spots = new Set(level);
    const next = [...level];
    const order = (list: OrgPage[]) => list.map((p) => (spots.has(p.id) ? next.shift()! : p.id));
    const ids = order(top).flatMap((id) => [id, ...order(under(id))]);
    show(ids);
    run(() => reorderPages(orgId, ids));
  }

  const edit = "rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:border-emerald-500 dark:border-neutral-700";
  const arrow =
    "rounded-md px-2 py-1 text-neutral-500 hover:bg-neutral-100 disabled:opacity-30 disabled:hover:bg-transparent dark:hover:bg-neutral-800";
  const row = (p: OrgPage, i: number, list: OrgPage[], grip: React.ReactNode) => {
    const move = (by: -1 | 1) =>
      reorder(
        arrayMove(
          list.map((x) => x.id),
          i,
          i + by,
        ),
      );
    return (
      <div className="flex items-center gap-1 py-2">
        {list.length > 1 && grip}
        <Link draggable={false} href={`/${orgSlug}/pages/${p.slug}`} className="min-w-0 flex-1 truncate font-medium hover:underline">
          {p.title}
        </Link>
        {list.length > 1 && (
          <>
            <button type="button" aria-label={`Move ${p.title} up`} disabled={busy || !i} onClick={() => move(-1)} className={arrow}>
              ↑
            </button>
            <button
              type="button"
              aria-label={`Move ${p.title} down`}
              disabled={busy || i === list.length - 1}
              onClick={() => move(1)}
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
  };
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
          <SortableList ids={top.map((p) => p.id)} onReorder={reorder}>
            <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {top.map((p, i) => (
                <SortableItem key={p.id} id={p.id} label={p.title} disabled={busy || top.length < 2}>
                  {(grip) => (
                    <>
                      {row(p, i, top, grip)}
                      {under(p.id).length > 0 && (
                        <SortableList ids={under(p.id).map((c) => c.id)} onReorder={reorder}>
                          <ul className="ml-3 border-l border-neutral-200 pl-3 dark:border-neutral-800">
                            {under(p.id).map((c, j, list) => (
                              <SortableItem key={c.id} id={c.id} label={c.title} disabled={busy || list.length < 2}>
                                {(grip) => row(c, j, list, grip)}
                              </SortableItem>
                            ))}
                          </ul>
                        </SortableList>
                      )}
                    </>
                  )}
                </SortableItem>
              ))}
            </ul>
          </SortableList>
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
