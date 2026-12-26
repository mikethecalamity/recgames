"use client";

import { Icon } from "@/components/icon";
import { type CSSProperties, useState, useTransition, type ReactNode } from "react";
import { inputClass } from "@/components/autosave";
import { Checkbox } from "@/components/ui";
import { NOT_NEEDED } from "@/components/set-boxes";
import { openRows } from "@/lib/games/link-page";
import { checkScore, type Score, type ResultStatus } from "@/lib/games/scorecard";
import type { MatchFormat, SetRules } from "@/lib/games/sets";
import { saveGameScore, setExhibition } from "./actions";

const OTHER = {
  "": "Forfeit, cancel…",
  "forfeit-home": "",
  "forfeit-away": "",
  cancelled: "Cancelled",
  postponed: "Postponed",
  clear: "Clear the score",
};
type Other = keyof typeof OTHER;

function statusText(score: Score, result: ResultStatus, home: string, away: string) {
  if (score.status === "cancelled") return "Cancelled";
  if (score.status === "postponed") return "Postponed";
  if (score.status === "forfeit") return `${score.forfeit === "home" ? away : home} forfeited`;
  return result === "confirmed" ? "✓ Confirmed" : result === "entered" ? "Entered, not confirmed" : "";
}

/** One game: a box per set, the other outcomes in a list, and its own Save. What's typed stays if a save fails. */
export function GameCard({
  leagueId,
  matchId,
  when,
  refLine,
  home,
  away,
  format,
  rules,
  setWord,
  saved,
  result: savedResult,
  exhibition,
  onSaved,
}: {
  leagueId: string;
  matchId: string;
  when: string;
  /** Who refs it, with a way to change that */
  refLine?: ReactNode;
  home: string;
  away: string;
  format: MatchFormat;
  rules?: SetRules;
  setWord: string;
  saved: Score;
  result: ResultStatus;
  /** Left out for a playoff game, which always counts */
  exhibition?: boolean;
  onSaved?: () => void;
}) {
  const boxes = (s: Score) =>
    Array.from({ length: format.sets }, (_, i) => [s.sets[i]?.home.toString() ?? "", s.sets[i]?.away.toString() ?? ""]);
  const [rows, setRows] = useState(() => boxes(saved));
  const [other, setOther] = useState<Other>("");
  const [dirty, setDirty] = useState(false);
  const [now, setNow] = useState({ score: saved, result: savedResult });
  const [friendly, setFriendly] = useState(!!exhibition);
  const marked = friendly !== !!exhibition;
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  const many = format.sets > 3;
  const open = openRows(rows, format);
  const filled = rows.slice(0, open).reduce((n, r, i) => (r[0] || r[1] ? i + 1 : n), 0);
  const typed = rows.slice(0, filled).map(([h, a]) => ({ home: h === "" ? null : Number(h), away: a === "" ? null : Number(a) }));
  const score = (): unknown => {
    if (other === "forfeit-home" || other === "forfeit-away") {
      // "forfeit-home" = the home team forfeits, so away wins
      return { status: "forfeit", forfeit: other === "forfeit-home" ? "away" : "home" };
    }
    if (other === "cancelled" || other === "postponed") return { status: other };
    return { status: "final", sets: other === "clear" ? [] : typed };
  };
  const check = checkScore(score(), format, { rules });
  const warnings = dirty && "warnings" in check ? check.warnings : [];

  function save() {
    if (dirty && "error" in check) return setError(check.error);
    setError("");
    start(async () => {
      try {
        if (dirty && "score" in check) {
          const r = await saveGameScore(leagueId, matchId, check.score);
          if ("error" in r) return setError(r.error);
          setNow({ score: check.score, result: r.status });
          setRows(boxes(check.score));
          setOther("");
          setDirty(false);
        }
        // Last: it refreshes the page, which starts this card over
        if (marked) {
          const r = await setExhibition(leagueId, matchId, friendly);
          if (r.error) return setError(r.error);
        }
        onSaved?.();
      } catch {
        setError("Couldn't save. Check your connection, then try again.");
      }
    });
  }

  return (
    <li className="space-y-2 py-3">
      <p className="flex flex-wrap justify-between gap-x-3 text-xs text-neutral-500">
        <span>{when}</span>
        <span>{statusText(now.score, now.result, home, away)}</span>
      </p>
      <div
        // Beside the boxes, or above them on a phone when there are too many for both
        className={`grid items-center gap-1.5 ${
          many
            ? "grid-cols-[repeat(var(--sets),minmax(0,3.5rem))] sm:grid-cols-[minmax(0,1fr)_repeat(var(--sets),minmax(2.25rem,3.5rem))]"
            : "grid-cols-[minmax(0,1fr)_repeat(var(--sets),minmax(2.75rem,3.5rem))]"
        }`}
        style={{ "--sets": format.sets } as CSSProperties}
      >
        {format.sets > 1 && (
          <>
            <span className={many ? "hidden sm:block" : ""} />
            {rows.map((_, i) => (
              <span key={i} className="text-center text-xs text-neutral-500">
                {i + 1}
              </span>
            ))}
          </>
        )}
        {[home, away].map((team, side) => (
          <div key={side} className="contents">
            <span className={`min-w-0 text-sm font-medium break-words ${many ? "col-span-full sm:col-span-1" : ""}`}>{team}</span>
            {rows.map((r, i) => (
              <input
                key={i}
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={3}
                aria-label={`${team}, ${setWord} ${i + 1}`}
                value={i < open ? r[side] : ""}
                placeholder={i < open ? undefined : "–"}
                disabled={pending || i >= open}
                onChange={(e) => {
                  const v = e.target.value.replace(/\D/g, "");
                  setRows((all) => all.map((x, n) => (n === i ? (side ? [x[0], v] : [v, x[1]]) : x)));
                  setOther("");
                  setDirty(true);
                  setError("");
                }}
                className={`${inputClass} h-12 w-full px-0.5! text-center text-lg tabular-nums ${i < open ? "" : "bg-neutral-100! dark:bg-neutral-800!"}`}
              />
            ))}
          </div>
        ))}
      </div>
      {open < rows.length && <p className="text-xs text-neutral-500">{NOT_NEEDED}</p>}
      {warnings.map((w) => (
        <p key={w} className="text-xs text-amber-700 dark:text-amber-400">
          <Icon name="warning" label="Warning" /> {w}
        </p>
      ))}
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      {exhibition !== undefined && (
        <Checkbox
          label="Exhibition"
          hint="Doesn't count in the standings"
          checked={friendly}
          disabled={pending}
          onChange={(e) => {
            setFriendly(e.target.checked);
            setError("");
          }}
        />
      )}
      <div className="flex items-center justify-between gap-2">
        <select
          aria-label={`Other outcomes for ${home} vs ${away}`}
          value={other}
          disabled={pending}
          onChange={(e) => {
            setOther(e.target.value as Other);
            setDirty(e.target.value !== "");
            setError("");
          }}
          className={`${inputClass} min-w-0 text-sm`}
        >
          {(Object.keys(OTHER) as Other[]).map((k) => (
            <option key={k} value={k}>
              {k === "forfeit-home" ? `${home} forfeits` : k === "forfeit-away" ? `${away} forfeits` : OTHER[k]}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={save}
          disabled={pending || !(dirty || marked)}
          className="shrink-0 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-emerald-700 disabled:opacity-40"
        >
          {pending ? "Saving…" : "Save"}
        </button>
      </div>
      {refLine}
    </li>
  );
}
