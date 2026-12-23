import type { ReactNode } from "react";
import { Select } from "@/components/ui";
import type { Candidate } from "@/lib/player-match";

/** One "who or what is this?" in an import: the file's name, and the choices. Every row lines up the same: stacked on a phone, two columns past it. */
export function MatchRow({
  children,
  value,
  ask,
  options,
  disabled,
  onChange,
}: {
  children: ReactNode;
  value: string | null | undefined;
  /** Shown until something is picked */
  ask: string;
  options: { value: string; label: string }[];
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <label className="grid gap-1 py-2 text-sm sm:grid-cols-2 sm:items-center sm:gap-3">
      <span className="min-w-0 break-words">{children}</span>
      <Select
        value={value ?? ""}
        disabled={disabled}
        className={`!py-1.5 !text-sm ${value ? "" : "!border-amber-500"}`}
        onChange={(e) => onChange(e.target.value)}
      >
        {!value && (
          <option value="" disabled>
            {ask}
          </option>
        )}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </label>
  );
}

/** Which existing player an imported name could be, or someone new. */
export const playerOptions = (candidates: Candidate[]) => [
  ...candidates.map((c) => ({ value: c.player_id, label: `${c.name} (${c.reason})` })),
  { value: "new", label: "New player" },
];

/** Linked without asking (see linkPlayer): the only player with exactly this first and last name. */
export const matchedByName = (p: { last_name: string; candidates: Candidate[]; choice?: string | null }) =>
  !!p.choice && !!p.last_name.trim() && p.candidates.filter((c) => c.reason === "same name").length === 1;
