"use client";

import { useUndoLater } from "@/components/undo-later";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AddButton, inputClass, TrashButton } from "@/components/autosave";
import { isContactMatch, type NameMatch } from "@/lib/name-match";
import { initials, photoUrl } from "@/lib/photos";
import { fieldValuesOf, type CustomField, type PlayerWithContact } from "@/lib/types";
import { deletePlayer, reattachPlayer, savePlayerRow, setPlayersActive } from "./actions";
import { uid } from "@/lib/uid";

type Values = {
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  fields: Record<string, string>;
};

type Row = {
  key: string;
  id?: string;
  slug?: string;
  photo_path: string | null;
  /** Only active players can be checked into a season */
  active: boolean;
  /** When they were added (sorted by the full time; shown as the date) */
  added?: string;
  /** What's saved */
  saved: Values;
  /** What's in the inputs while editing */
  draft: Values;
  editing: boolean;
  saving?: boolean;
  error?: string;
  /** Similar existing players, waiting for the "new person?" answer */
  matches?: NameMatch[];
};

type Sort = { by: "first_name" | "last_name" | "added"; dir: 1 | -1 };

const blank: Values = { first_name: "", last_name: "", email: "", phone: "", fields: {} };

function toRow(p: PlayerWithContact): Row {
  const values: Values = {
    first_name: p.first_name,
    last_name: p.last_name,
    email: p.player_contacts?.email ?? "",
    phone: p.player_contacts?.phone ?? "",
    fields: Object.fromEntries(Object.entries(fieldValuesOf(p)).map(([k, v]) => [k, String(v)])),
  };
  return {
    key: p.id,
    id: p.id,
    slug: p.slug,
    photo_path: p.photo_path,
    active: p.active,
    added: p.created_at,
    saved: values,
    draft: values,
    editing: false,
  };
}

const cell = `${inputClass} w-full min-w-0 py-1.5 text-sm`;

/** Players table: read-only rows with a pencil to edit, ✓ to save and ✕ to cancel. */
export function PlayersTable({
  slug,
  orgId,
  fields,
  initial,
  nameSort = "first",
}: {
  slug: string;
  orgId: string;
  fields: CustomField[];
  initial: PlayerWithContact[];
  /** The default sort */
  nameSort?: "first" | "last";
}) {
  const [rows, setRows] = useState<Row[]>(() => initial.map(toRow));
  const { later, pending: deleting } = useUndoLater();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>({ by: nameSort === "last" ? "last_name" : "first_name", dir: 1 });
  // The last sort picked in this browser sticks (e.g. after opening a player and coming back)
  const sortKey = `recgames:players-sort:${slug}`;
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(sortKey) ?? "null") as Sort | null;
      const ok = saved && ["first_name", "last_name", "added"].includes(saved.by) && (saved.dir === 1 || saved.dir === -1);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring a browser-only setting after hydration
      if (ok) setSort(saved);
    } catch {}
  }, [sortKey]);
  const [status, setStatus] = useState<"active" | "inactive" | "all">("active");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [bulkNote, setBulkNote] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const update = (key: string, patch: Partial<Row> | ((r: Row) => Partial<Row>)) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...(typeof patch === "function" ? patch(r) : patch) } : r)));
  const setDraft = (key: string, patch: Partial<Values>) => update(key, (r) => ({ draft: { ...r.draft, ...patch } }));
  const remove = (key: string) => setRows((rs) => rs.filter((r) => r.key !== key));

  function add() {
    const key = `new-${uid()}`;
    setRows((rs) => [...rs, { key, photo_path: null, active: true, saved: blank, draft: blank, editing: true }]);
    setQuery("");
  }

  function cancel(row: Row) {
    if (!row.id) return remove(row.key);
    update(row.key, { draft: row.saved, editing: false, error: undefined, matches: undefined });
  }

  async function save(row: Row, confirmedNew = false) {
    const d = row.draft;
    if (!d.first_name.trim()) return update(row.key, { error: "First name is required." });
    update(row.key, { saving: true, error: undefined, matches: undefined });
    const result = await savePlayerRow(orgId, {
      id: row.id,
      first_name: d.first_name,
      last_name: d.last_name,
      email: d.email,
      phone: d.phone,
      field_values: d.fields,
      confirmedNew,
    }).catch((): Awaited<ReturnType<typeof savePlayerRow>> => ({ error: "Couldn't save. Check your connection and try again." }));
    if (result.possibleMatches) return update(row.key, { saving: false, matches: result.possibleMatches });
    if (result.error) return update(row.key, { saving: false, error: result.error });
    const clean: Values = {
      ...d,
      first_name: d.first_name.trim(),
      last_name: d.last_name.trim(),
      email: d.email.trim(),
      phone: d.phone.trim(),
    };
    update(row.key, {
      id: result.id,
      slug: result.slug,
      saved: clean,
      draft: clean,
      editing: false,
      saving: false,
      added: row.added ?? new Date().toISOString(),
    });
  }

  // "No, it's them": this row's info goes onto the existing player (active again, still on their old rosters)
  async function reattach(row: Row, existingSlug: string) {
    update(row.key, { saving: true, error: undefined });
    const d = row.draft;
    const result = await reattachPlayer(orgId, existingSlug, {
      first_name: d.first_name,
      last_name: d.last_name,
      email: d.email,
      phone: d.phone,
      field_values: d.fields,
    });
    if (result.error || !result.id) return update(row.key, { saving: false, error: result.error ?? "Couldn't save." });
    const clean = { ...d, first_name: d.first_name.trim(), last_name: d.last_name.trim(), email: d.email.trim(), phone: d.phone.trim() };
    setRows((rs) =>
      rs
        .filter((r) => r.key !== row.key)
        .map((r) => (r.id === result.id ? { ...r, saved: clean, draft: clean, active: true, editing: false, error: undefined } : r)),
    );
  }

  // Gone right away, with an Undo bar; really deleted once the bar goes away
  function destroy(row: Row) {
    const id = row.id!;
    later(id, `Deleted ${`${row.saved.first_name} ${row.saved.last_name}`.trim()}`, async () => {
      const result = await deletePlayer(orgId, id);
      if (result.error) return result;
      // On a roster: they stay (name only, inactive) so old rosters keep their name
      if (result.kept) {
        const cleared = { ...blank, first_name: row.saved.first_name, last_name: row.saved.last_name };
        update(row.key, { saved: cleared, draft: cleared, active: false, photo_path: null });
      } else remove(row.key);
    });
  }

  function toggleSort(by: Sort["by"]) {
    setSort((s) => {
      const next: Sort = s.by === by ? { by, dir: s.dir === 1 ? -1 : 1 } : { by, dir: 1 };
      try {
        localStorage.setItem(sortKey, JSON.stringify(next));
      } catch {}
      return next;
    });
  }

  /** Bulk: mark the checked players active or inactive. */
  async function markSelected(active: boolean) {
    const ids = rows.filter((r) => r.id && selected.has(r.id)).map((r) => r.id!);
    if (!ids.length) return;
    setBulkBusy(true);
    setBulkError(null);
    setBulkNote(null);
    const r = await setPlayersActive(orgId, ids, active);
    setBulkBusy(false);
    if (r.error) return setBulkError(r.error);
    const changed = new Set(r.changed ?? []);
    setRows((rs) => rs.map((row) => (row.id && changed.has(row.id) ? { ...row, active } : row)));
    setSelected(new Set());
    if (r.blocked?.length) {
      setBulkNote(
        `Still active (on a season that isn't archived yet): ${r.blocked.map((b) => `${b.name} (${b.season})`).join(", ")}. They can be marked inactive once that season is archived.`,
      );
    }
  }

  const q = query.trim().toLowerCase();
  const matches = (r: (typeof rows)[number]) =>
    !q || `${r.saved.first_name} ${r.saved.last_name} ${r.saved.email}`.toLowerCase().includes(q);
  // The counts follow the search: "miller" → Active (2), Inactive (1)
  const counts = {
    active: rows.filter((r) => r.id && r.active && matches(r)).length,
    inactive: rows.filter((r) => r.id && !r.active && matches(r)).length,
  };
  const nameBy = sort.by === "last_name" ? "last_name" : "first_name";
  const other = nameBy === "first_name" ? "last_name" : "first_name";
  const visible = rows
    .filter((r) => !r.id || !deleting.has(r.id))
    .filter((r) => !r.id || r.editing || status === "all" || r.active === (status === "active"))
    .filter((r) => !r.id || r.editing || matches(r))
    .sort((a, b) => {
      if (!a.id || !b.id) return Number(!a.id) - Number(!b.id); // new rows stay at the bottom
      const byName =
        a.saved[nameBy].localeCompare(b.saved[nameBy], undefined, { sensitivity: "base" }) ||
        a.saved[other].localeCompare(b.saved[other], undefined, { sensitivity: "base" });
      // Added: by the full time (the date alone often ties), then name
      if (sort.by === "added") return sort.dir * ((a.added ?? "").localeCompare(b.added ?? "") || byName);
      return sort.dir * byName;
    });

  // Fixed widths: the table scrolls sideways on phones instead of squashing cells
  const selectable = visible.filter((r) => r.id).map((r) => r.id!);
  const selectedRows = rows.filter((r) => r.id && selected.has(r.id));
  const allChecked = selectable.length > 0 && selectable.every((id) => selected.has(id));
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const columns = `1.5rem 2.5rem 7.5rem 7.5rem 12rem 8rem ${fields.map((f) => (f.type === "text" ? "9rem" : "6.5rem")).join(" ")} 6.5rem 4.75rem`;
  const sortHeader = (by: Sort["by"], label: string) => (
    <button
      type="button"
      onClick={() => toggleSort(by)}
      className="flex items-center gap-1 text-left hover:text-neutral-900 dark:hover:text-neutral-100"
    >
      {label}
      <span aria-hidden className={sort.by === by ? "" : "opacity-30"}>
        {sort.by === by && sort.dir === -1 ? "▼" : "▲"}
      </span>
    </button>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`Search ${rows.filter((r) => r.id).length} players`}
          aria-label="Search players"
          className={`${inputClass} w-full max-w-xs`}
        />
        <div className="flex gap-1 rounded-lg bg-neutral-100 p-1 text-sm font-medium dark:bg-neutral-900" role="tablist" aria-label="Show">
          {(
            [
              ["active", `Active (${counts.active})`],
              ["inactive", `Inactive (${counts.inactive})`],
              ["all", "All"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={status === value}
              onClick={() => {
                setStatus(value);
                setSelected(new Set());
              }}
              className={`rounded-md px-3 py-1 ${
                status === value
                  ? "bg-white shadow-sm dark:bg-neutral-800"
                  : "text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <p className="text-xs text-neutral-500">
        Only active players can be checked into a new season. Players on a season that isn&apos;t archived yet stay active. Check boxes to
        change several at once.
      </p>
      {bulkNote && (
        <p className="flex items-start justify-between gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          {bulkNote}
          <button type="button" onClick={() => setBulkNote(null)} aria-label="Dismiss" className="px-1 text-amber-700 dark:text-amber-300">
            ✕
          </button>
        </p>
      )}
      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm dark:bg-emerald-950/40">
          <span className="font-medium">{selected.size} selected</span>
          {/* Only what applies: inactive players can be marked active, active ones inactive */}
          {selectedRows.some((r) => !r.active) && (
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => markSelected(true)}
              className="rounded-lg bg-emerald-600 px-3 py-1 font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              Mark active
            </button>
          )}
          {selectedRows.some((r) => r.active) && (
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => markSelected(false)}
              className="rounded-lg border border-neutral-300 px-3 py-1 font-medium hover:bg-white disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
            >
              Mark inactive
            </button>
          )}
          <button type="button" onClick={() => setSelected(new Set())} className="px-2 py-1 text-neutral-500 hover:underline">
            Clear
          </button>
          {bulkError && <span className="text-red-600 dark:text-red-400">{bulkError}</span>}
        </div>
      )}

      <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <div className="min-w-max space-y-1">
          <div className="grid items-end gap-1.5 px-1 text-xs font-medium text-neutral-500" style={{ gridTemplateColumns: columns }}>
            <input
              type="checkbox"
              aria-label="Select all shown"
              checked={allChecked}
              disabled={!selectable.length}
              onChange={() => setSelected(allChecked ? new Set() : new Set(selectable))}
              className="h-4 w-4 accent-emerald-600"
            />
            <span />
            {sortHeader("first_name", "First name")}
            {sortHeader("last_name", "Last name")}
            <span>Email</span>
            <span>Phone</span>
            {fields.map((f) => (
              <span key={f.id}>{f.name}</span>
            ))}
            {sortHeader("added", "Added")}
            <span />
          </div>

          {visible.map((row) => (
            <div
              key={row.key}
              className={`rounded-lg px-1 py-1 ${row.editing ? "bg-emerald-50/60 dark:bg-emerald-950/30" : ""}`}
              onKeyDown={(e) => {
                if (!row.editing) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  save(row);
                } else if (e.key === "Escape") {
                  cancel(row);
                }
              }}
            >
              <div
                className={`grid min-h-10 items-center gap-1.5 ${row.active ? "" : "opacity-60"}`}
                style={{ gridTemplateColumns: columns }}
              >
                {row.id ? (
                  <input
                    type="checkbox"
                    aria-label={`Select ${row.saved.first_name} ${row.saved.last_name}`}
                    checked={selected.has(row.id)}
                    onChange={() => toggle(row.id!)}
                    className="h-4 w-4 accent-emerald-600"
                  />
                ) : (
                  <span />
                )}
                <Avatar row={row} slug={slug} />
                {row.editing ? (
                  <>
                    <input
                      value={row.draft.first_name}
                      placeholder="First"
                      aria-label="First name"
                      autoFocus
                      onChange={(e) => setDraft(row.key, { first_name: e.target.value })}
                      className={cell}
                    />
                    <input
                      value={row.draft.last_name}
                      placeholder="Last"
                      aria-label="Last name"
                      onChange={(e) => setDraft(row.key, { last_name: e.target.value })}
                      className={cell}
                    />
                    <input
                      type="email"
                      value={row.draft.email}
                      aria-label="Email"
                      onChange={(e) => setDraft(row.key, { email: e.target.value })}
                      className={cell}
                    />
                    <input
                      type="tel"
                      value={row.draft.phone}
                      aria-label="Phone"
                      onChange={(e) => setDraft(row.key, { phone: e.target.value })}
                      className={cell}
                    />
                    {fields.map((f) => (
                      <FieldInput
                        key={f.id}
                        field={f}
                        value={row.draft.fields[f.id] ?? ""}
                        onChange={(v) => setDraft(row.key, { fields: { ...row.draft.fields, [f.id]: v } })}
                      />
                    ))}
                    <Text>{addedDate(row.added)}</Text>
                    <span className="flex">
                      <IconButton label="Save" onClick={() => save(row)} disabled={row.saving} tone="save">
                        <path strokeLinecap="round" strokeLinejoin="round" d="m5 12 5 5L20 7" />
                      </IconButton>
                      <IconButton label="Cancel" onClick={() => cancel(row)} disabled={row.saving} tone="cancel">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6 6 18" />
                      </IconButton>
                    </span>
                  </>
                ) : (
                  <>
                    <Text>{row.saved.first_name}</Text>
                    <span className="flex min-w-0 items-center gap-1.5">
                      <Text>{row.saved.last_name}</Text>
                      {!row.active && (
                        <span className="shrink-0 rounded-full bg-neutral-200 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                          Inactive
                        </span>
                      )}
                    </span>
                    <Text>{row.saved.email}</Text>
                    <Text>{row.saved.phone}</Text>
                    {fields.map((f) => (
                      <Text key={f.id}>{row.saved.fields[f.id]}</Text>
                    ))}
                    <Text>{addedDate(row.added)}</Text>
                    <span className="flex">
                      <IconButton
                        label={`Edit ${row.saved.first_name}`}
                        onClick={() => update(row.key, { editing: true, error: undefined })}
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d="M16.9 4.1a2.1 2.1 0 0 1 3 3L8 19l-4 1 1-4L16.9 4.1Z" />
                      </IconButton>
                      <TrashButton label={`Delete ${row.saved.first_name}`} onClick={() => destroy(row)} />
                    </span>
                  </>
                )}
              </div>

              {row.matches && row.matches.some((m) => isContactMatch(m.reason)) && (
                // Same email or phone: that's someone already in the organization (two players can't share them)
                <div className="ml-12 mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm dark:bg-amber-950/40">
                  {row.matches
                    .filter((m) => isContactMatch(m.reason))
                    .slice(0, 1)
                    .map((m) => (
                      <span key={m.slug}>
                        <Link href={`/${slug}/admin/players/${m.slug}`} className="font-semibold underline">
                          {m.name}
                        </Link>{" "}
                        already has that {m.reason === "same email" ? "email" : "phone number"}, so this is probably them. Edit {m.name}{" "}
                        instead?
                      </span>
                    ))}
                  <button
                    type="button"
                    onClick={() => remove(row.key)}
                    className="rounded-lg px-3 py-1 text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
                  >
                    Discard this row
                  </button>
                </div>
              )}
              {row.matches && !row.matches.some((m) => isContactMatch(m.reason)) && (
                <div className="ml-12 mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm dark:bg-amber-950/40">
                  <span>
                    You already have{" "}
                    {row.matches.map((m, i) => (
                      <span key={m.slug}>
                        {i > 0 && " and "}
                        <Link href={`/${slug}/admin/players/${m.slug}`} className="font-semibold underline">
                          {m.name}
                        </Link>
                      </span>
                    ))}
                    . Is {row.draft.first_name} {row.draft.last_name} a new person?
                  </span>
                  <button
                    type="button"
                    onClick={() => save(row, true)}
                    className="rounded-lg bg-emerald-600 px-3 py-1 font-medium text-white hover:bg-emerald-700"
                  >
                    Yes, add them
                  </button>
                  {row.matches.map((m) => (
                    <button
                      key={m.slug}
                      type="button"
                      onClick={() => reattach(row, m.slug)}
                      className="rounded-lg border border-emerald-600 px-3 py-1 font-medium text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
                    >
                      No, it&apos;s {m.name}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => remove(row.key)}
                    className="rounded-lg px-3 py-1 text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
                  >
                    No, discard this row
                  </button>
                </div>
              )}
              {row.error && <p className="pl-12 pt-1 text-xs text-red-600 dark:text-red-400">{row.error}</p>}
            </div>
          ))}
          {visible.length === 0 && (
            <p className="px-1 py-6 text-sm text-neutral-500">
              {!rows.length
                ? "No players yet."
                : q
                  ? "No players match that search."
                  : status === "inactive"
                    ? "No inactive players."
                    : "No players here."}
            </p>
          )}
        </div>
      </div>

      <div className="border-t border-neutral-200 pt-3 dark:border-neutral-800">
        <AddButton onClick={add}>Add player</AddButton>
      </div>
    </div>
  );
}

function Text({ children }: { children?: string }) {
  return <span className={`truncate px-1 text-sm ${children ? "" : "text-neutral-400"}`}>{children || "—"}</span>;
}

function IconButton({
  label,
  onClick,
  disabled,
  tone,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  tone?: "save" | "cancel";
  children: React.ReactNode;
}) {
  const color =
    tone === "save"
      ? "text-emerald-600 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950"
      : tone === "cancel"
        ? "text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
        : "text-neutral-400 hover:bg-neutral-100 hover:text-emerald-700 dark:hover:bg-neutral-800";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={`rounded-lg p-2 transition disabled:opacity-40 ${color}`}
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
        {children}
      </svg>
    </button>
  );
}

function FieldInput({ field, value, onChange }: { field: CustomField; value: string; onChange: (v: string) => void }) {
  if (field.type === "choice") {
    return (
      <select value={value} aria-label={field.name} onChange={(e) => onChange(e.target.value)} className={cell}>
        <option value="">—</option>
        {field.options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  }
  return (
    <input
      type={field.type === "number" ? "number" : "text"}
      inputMode={field.type === "number" ? "decimal" : undefined}
      value={value}
      aria-label={field.name}
      onChange={(e) => onChange(e.target.value)}
      className={cell}
    />
  );
}

function Avatar({ row, slug }: { row: Row; slug: string }) {
  const url = photoUrl(row.photo_path);
  const inner = url ? (
    // eslint-disable-next-line @next/next/no-img-element -- small Supabase Storage thumbnails
    <img src={url} alt="" className="h-9 w-9 rounded-full object-cover" />
  ) : (
    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-neutral-200 text-xs font-semibold text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
      {initials(row.saved.first_name || row.draft.first_name, row.saved.last_name || row.draft.last_name)}
    </span>
  );
  if (!row.id) return inner;
  return (
    <Link href={`/${slug}/admin/players/${row.id}`} title="Open player page" aria-label={`Open ${row.saved.first_name}'s page`}>
      {inner}
    </Link>
  );
}

/** "Apr 12, 2025" (the organization's local date) */
const addedDate = (iso?: string) =>
  iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
