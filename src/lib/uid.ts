/**
 * A random id for keys in the browser. crypto.randomUUID only exists on secure
 * pages (https or localhost), so this also works on http://10.0.2.2 or a LAN address.
 */
export function uid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}
