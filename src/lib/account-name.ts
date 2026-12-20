/** An admin's own first and last name, kept on their login (Supabase Auth user metadata). */

type WithMetadata = { user_metadata?: Record<string, unknown> | null } | null | undefined;

const clean = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, 60) : "");

export function accountName(user: WithMetadata): { first: string; last: string } | null {
  const first = clean(user?.user_metadata?.first_name);
  const last = clean(user?.user_metadata?.last_name);
  return first && last ? { first, last } : null;
}

/** "Jamie Rivera", or null if they haven't given their name yet */
export function accountFullName(user: WithMetadata): string | null {
  const n = accountName(user);
  return n ? `${n.first} ${n.last}` : null;
}

/** Reads the Your name form: both parts required. */
export function parseAccountName(first: unknown, last: unknown): { first: string; last: string } | { error: string } {
  const f = clean(first);
  const l = clean(last);
  if (!f || !l) return { error: "Enter your first and last name." };
  return { first: f, last: l };
}
