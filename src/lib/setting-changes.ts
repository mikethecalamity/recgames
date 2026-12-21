/** One changed setting on the Activity page: "Draft order: Random → Fixed" */
export interface Change {
  label: string;
  from: string;
  to: string;
}

/** What differs between two labelled views of the same settings (labels in the order of `after`). */
export function diffSettings(before: Record<string, string>, after: Record<string, string>): Change[] {
  return Object.keys(after)
    .filter((k) => (before[k] ?? "") !== (after[k] ?? ""))
    .map((k) => ({ label: k, from: before[k] ?? "", to: after[k] ?? "" }));
}

/**
 * Folds new changes into ones logged a few minutes earlier (autosave): each setting keeps its first
 * "from" and takes the latest "to"; settings changed back to where they started drop out.
 */
export function mergeChanges(earlier: Change[], later: Change[]): Change[] {
  const out = earlier.map((c) => ({ ...c }));
  for (const c of later) {
    // Same setting, picking up where the earlier change left off
    const prev = out.find((o) => o.label === c.label && o.to === c.from);
    if (prev) prev.to = c.to;
    else out.push({ ...c });
  }
  return out.filter((c) => c.from !== c.to);
}

export const onOff = (b: boolean | null | undefined) => (b ? "On" : "Off");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2027-03-01" → "Mar 2027" */
export const monthLabel = (d: string | null | undefined) => (d ? `${MONTHS[Number(d.slice(5, 7)) - 1] ?? "?"} ${d.slice(0, 4)}` : "None");
