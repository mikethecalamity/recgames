/** The options of a "Start from" list, under their headings. */
export function StartOptions({ starts }: { starts: { id: string; name: string; group: string }[] }) {
  return [...new Set(starts.map((s) => s.group))].map((group) => (
    <optgroup key={group} label={group}>
      {starts
        .filter((s) => s.group === group)
        .map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
    </optgroup>
  ));
}
