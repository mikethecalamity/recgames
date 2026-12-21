"use client";

import { useRef, useState } from "react";
import { AddButton, inputClass, focusLeft, SaveBar, StatusText, TrashButton, type RowStatus } from "@/components/autosave";
import type { CustomField, FieldType } from "@/lib/types";
import { deleteCustomField, saveCustomField } from "./actions";
import { uid } from "@/lib/uid";

type Row = {
  key: string;
  id?: string;
  name: string;
  type: FieldType;
  options: { key: string; value: string }[];
  /** Offered as a sort on the board's Players tab */
  sortable: boolean;
  dirty: boolean;
  status: RowStatus;
};

/** New choices get a random key (only ever created in event handlers, never while rendering). */
const option = (value = "") => ({ key: uid(), value });

/** Custom player fields with auto-save on leaving the row. */
export function FieldsEditor({ orgId, initial }: { orgId: string; initial: CustomField[] }) {
  const [rows, setRows] = useState<Row[]>(() =>
    initial.map((f) => ({
      key: f.id,
      id: f.id,
      name: f.name,
      type: f.type,
      options: f.options.map((value, i) => ({ key: `${f.id}-${i}`, value })),
      sortable: !!f.sortable,
      dirty: false,
      status: { state: "idle" },
    })),
  );
  const rowsRef = useRef(rows);
  /** Keep state (for rendering) and the ref (for async save handlers) in step. */
  function commitRows(next: Row[]) {
    rowsRef.current = next;
    setRows(next);
  }
  const [focusKey, setFocusKey] = useState<string | null>(null);

  function update(key: string, patch: Partial<Row> | ((r: Row) => Partial<Row>)) {
    commitRows(rowsRef.current.map((r) => (r.key === key ? { ...r, ...(typeof patch === "function" ? patch(r) : patch) } : r)));
  }
  function remove(key: string) {
    commitRows(rowsRef.current.filter((r) => r.key !== key));
  }

  function add() {
    const key = `new-${uid()}`;
    commitRows([...rowsRef.current, { key, name: "", type: "text", options: [], sortable: false, dirty: true, status: { state: "idle" } }]);
    setFocusKey(key);
  }

  function setType(row: Row, type: FieldType) {
    // Switching to a choice list starts with two empty choices to fill in
    const options = type === "choice" && row.options.length === 0 ? [option(), option()] : row.options;
    update(row.key, { type, options, dirty: true });
    if (type === "choice" && row.options.length === 0) setFocusKey(options[0].key);
  }

  function addChoice(row: Row) {
    const next = option();
    update(row.key, (r) => ({ options: [...r.options, next], dirty: true }));
    setFocusKey(next.key);
  }

  async function commit(key: string) {
    const row = rowsRef.current.find((r) => r.key === key);
    if (!row || !row.dirty || row.status.state === "saving") return;

    if (!row.name.trim()) {
      if (!row.id && row.type === "text") remove(key);
      else update(key, { status: { state: "error", error: "Name the field." } });
      return;
    }
    const choices = row.options.map((o) => o.value.trim()).filter(Boolean);
    if (row.type === "choice" && choices.length < 2) {
      update(key, { status: { state: "error", error: "Add at least 2 choices." } });
      return;
    }

    update(key, { status: { state: "saving" }, dirty: false });
    const result = await saveCustomField(orgId, { id: row.id, name: row.name, type: row.type, options: choices, sortable: row.sortable });
    if (result.error) {
      update(key, { dirty: true, status: { state: "error", error: result.error } });
      return;
    }
    update(key, { id: result.id, status: { state: "saved" } });
    setTimeout(() => {
      const current = rowsRef.current.find((r) => r.key === key);
      if (current?.status.state === "saved") update(key, { status: { state: "idle" } });
    }, 1500);
  }

  /** Save button: saves every row that still has unsaved edits. */
  async function saveAll() {
    await Promise.all(rowsRef.current.filter((r) => r.dirty).map((r) => commit(r.key)));
    return !rowsRef.current.some((r) => r.dirty || r.status.state === "error");
  }

  async function destroy(row: Row) {
    if (!row.id) return remove(row.key);
    if (!confirm(`Delete ${row.name}? Players' ${row.name} info will be hidden.`)) return;
    const result = await deleteCustomField(orgId, row.id);
    if (result.error) update(row.key, { status: { state: "error", error: result.error } });
    else remove(row.key);
  }

  return (
    <div className="space-y-3">
      <ul className="space-y-4">
        {rows.map((row) => (
          <li key={row.key} onBlur={(e) => focusLeft(e) && commit(row.key)} className="space-y-2">
            <div className="flex items-center gap-2">
              <input
                value={row.name}
                placeholder="Field name"
                aria-label="Field name"
                autoFocus={focusKey === row.key}
                onChange={(e) => update(row.key, { name: e.target.value, dirty: true })}
                className={`${inputClass} min-w-0 flex-1`}
              />
              <select
                value={row.type}
                aria-label="Field type"
                onChange={(e) => setType(row, e.target.value as FieldType)}
                className={inputClass}
              >
                <option value="text">Short text</option>
                <option value="number">Number</option>
                <option value="choice">Choice list</option>
              </select>
              <TrashButton label={`Delete ${row.name || "field"}`} onClick={() => destroy(row)} />
            </div>

            {row.type === "choice" && (
              <div className="space-y-2 border-l-2 border-neutral-200 pl-3 dark:border-neutral-800">
                {row.options.map((opt, i) => (
                  <div key={opt.key} className="flex items-center gap-2">
                    <input
                      value={opt.value}
                      placeholder={`Choice ${i + 1}`}
                      aria-label={`Choice ${i + 1}`}
                      autoFocus={focusKey === opt.key}
                      onChange={(e) =>
                        update(row.key, (r) => ({
                          options: r.options.map((o) => (o.key === opt.key ? { ...o, value: e.target.value } : o)),
                          dirty: true,
                        }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addChoice(row);
                        }
                      }}
                      className={`${inputClass} min-w-0 flex-1`}
                    />
                    <button
                      type="button"
                      aria-label={`Remove choice ${i + 1}`}
                      onClick={() => update(row.key, (r) => ({ options: r.options.filter((o) => o.key !== opt.key), dirty: true }))}
                      className="rounded-lg px-2 py-1 text-xl leading-none text-neutral-400 hover:text-red-600"
                    >
                      ×
                    </button>
                  </div>
                ))}
                <AddButton onClick={() => addChoice(row)}>Add choice</AddButton>
              </div>
            )}

            <label className="flex w-fit cursor-pointer items-center gap-2 pl-1 text-sm">
              <input
                type="checkbox"
                checked={row.sortable}
                onChange={(e) => {
                  update(row.key, { sortable: e.target.checked, dirty: true });
                  void commit(row.key);
                }}
                className="h-4 w-4 accent-emerald-600"
              />
              Sortable
              <span className="text-xs text-neutral-500">(a sort on the Players tab, with the value under each name)</span>
            </label>

            <div className="h-4 pl-1">
              <StatusText status={row.status} />
            </div>
          </li>
        ))}
      </ul>
      <SaveBar onSave={saveAll}>
        <AddButton onClick={add}>Add field</AddButton>
      </SaveBar>
    </div>
  );
}
