/** "1A73E8", "#1a73e8" or "#abc" as "#1a73e8"; null when it isn't a color. */
export function hexColor(v: string): string | null {
  const h = v.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{6}$/.test(h)) return `#${h}`;
  return /^[0-9a-f]{3}$/.test(h) ? `#${[...h].map((c) => c + c).join("")}` : null;
}
