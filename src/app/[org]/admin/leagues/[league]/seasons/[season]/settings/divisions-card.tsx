"use client";

import { useRef, useState } from "react";
import { AddButton, inputClass, StatusText, TrashButton, type RowStatus } from "@/components/autosave";
import { Card, Switch } from "@/components/ui";
import { uid } from "@/lib/uid";
import { saveDivisions } from "../../actions";

type Row = { key: string; id?: string; name: string };
type State = { on: boolean; counts: boolean; rows: Row[] };

/** The season's divisions: a switch, their names, and whether games between them count. Saves as you go; on needs two names. */
export function DivisionsCard({
  leagueId,
  seasonId,
  initial,
  teams,
  seeded,
  archived,
}: {
  leagueId: string;
  seasonId: string;
  initial: { on: boolean; counts: boolean; divisions: { id: string; name: string }[] };
  /** How many teams each division has, by id */
  teams: Record<string, number>;
  /** Playoff seeds are filled already */
  seeded: boolean;
  archived: boolean;
}) {
  const [now, setNow] = useState<State>({
    on: initial.on,
    counts: initial.counts,
    rows: initial.divisions.map((d) => ({ ...d, key: d.id })),
  });
  const [status, setStatus] = useState<RowStatus>({ state: "idle" });
  const [moved, setMoved] = useState(false);
  const latest = useRef(now);
  // What the switches are saved with while a name in a box can't be
  const saved = useRef(initial.divisions);
  const deleted = useRef<string[]>([]);
  const busy = useRef(false);
  const again = useRef(false);
  const update = (next: State) => {
    latest.current = next;
    setNow(next);
  };
  const named = (rows: Row[]) => rows.filter((r) => r.name.trim());

  async function save() {
    if (busy.current) {
      again.current = true;
      return;
    }
    const { on, counts, rows } = latest.current;
    const list = named(rows);
    const bad = rows.some((r) => r.id && !r.name.trim())
      ? "Name every division."
      : new Set(list.map((r) => r.name.trim().toLowerCase())).size !== list.length
        ? "Two divisions have the same name."
        : null;
    const gone = [...deleted.current];
    const send = bad ? saved.current.filter((d) => !gone.includes(d.id)) : list.map((x) => ({ id: x.id, name: x.name.trim() }));
    busy.current = true;
    setStatus({ state: "saving" });
    try {
      const r = await saveDivisions(leagueId, seasonId, {
        on: on && send.length >= 2,
        counts,
        divisions: send,
        deleted: gone,
      });
      if ("error" in r) setStatus({ state: "error", error: r.error });
      else {
        saved.current = r.divisions;
        deleted.current = deleted.current.filter((id) => !gone.includes(id));
        if (!bad) {
          // The new ones have ids now
          const ids = new Map(list.map((x, i) => [x.key, r.divisions[i]?.id]));
          update({ ...latest.current, rows: latest.current.rows.map((x) => ({ ...x, id: x.id ?? ids.get(x.key) })) });
        }
        setStatus(bad ? { state: "error", error: bad } : { state: "saved" });
      }
    } catch {
      setStatus({ state: "error", error: "Couldn't save. Check your connection." });
    }
    busy.current = false;
    if (again.current) {
      again.current = false;
      void save();
    }
  }
  const tap = (next: State) => {
    update(next);
    void save();
  };
  const blank = (): Row => ({ key: uid(), name: "" });

  function toggle(on: boolean) {
    const rows = [...now.rows];
    while (on && rows.length < 2) rows.push(blank());
    tap({ ...now, on, rows });
  }
  function remove(row: Row) {
    const count = row.id ? (teams[row.id] ?? 0) : 0;
    const what = count === 1 ? "1 team is in it and will have no division." : `${count} teams are in it and will have no division.`;
    if (count && !confirm(`Delete ${row.name}? ${what}`)) return;
    if (row.id) deleted.current.push(row.id);
    tap({ ...now, rows: now.rows.filter((r) => r.key !== row.key) });
  }

  return (
    <Card>
      <Switch
        label={
          <span role="heading" aria-level={2} className="text-lg font-semibold">
            Divisions
          </span>
        }
        hint="Each has its own standings. Put teams in them on the Teams page."
        checked={now.on}
        disabled={archived}
        onChange={(e) => toggle(e.target.checked)}
      />
      {now.on && (
        <div className="space-y-4">
          {named(now.rows).length < 2 && (
            <p className="text-sm text-amber-700 dark:text-amber-400">Name at least two divisions. Until then they&apos;re off.</p>
          )}
          <ul className="space-y-2">
            {now.rows.map((r, i) => (
              <li key={r.key} className="flex items-center gap-2">
                <input
                  value={r.name}
                  maxLength={100}
                  disabled={archived}
                  onChange={(e) => update({ ...now, rows: now.rows.map((x) => (x.key === r.key ? { ...x, name: e.target.value } : x)) })}
                  onBlur={() => void save()}
                  onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                  placeholder={["North", "South"][i] ?? "Division name"}
                  aria-label={`Division ${i + 1} name`}
                  autoComplete="off"
                  className={`${inputClass} min-w-0 flex-1`}
                />
                {/* Two is the fewest: to have none, turn them off */}
                {now.rows.length > 2 && !archived && <TrashButton label={`Delete ${r.name || "division"}`} onClick={() => remove(r)} />}
              </li>
            ))}
          </ul>
          {!archived && now.rows.length < 20 && (
            <AddButton onClick={() => update({ ...now, rows: [...now.rows, blank()] })}>Add division</AddButton>
          )}
          <Switch
            label="Cross-division games count in the standings"
            hint="Off, games between two divisions are still played and scored, but left out of the standings and playoff seeds."
            checked={now.counts}
            disabled={archived}
            onChange={(e) => {
              setMoved(true);
              tap({ ...now, counts: e.target.checked });
            }}
          />
          {moved && seeded && (
            <p className="text-sm text-amber-700 dark:text-amber-400">
              Teams already in a bracket stay there. To seed it from the new standings, use Fill on the season&apos;s page.
            </p>
          )}
        </div>
      )}
      <StatusText status={status} />
    </Card>
  );
}
