/** Same rules as the database: emails ignore case and spaces; phones compare digits (a leading US "1" ignored). */
export function emailKey(email: string | null | undefined): string | null {
  const k = (email ?? "").trim().toLowerCase();
  return k || null;
}

export function phoneKey(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  const k = /^1\d{10}$/.test(digits) ? digits.slice(1) : digits;
  return k || null;
}

/**
 * Two players in an organization sharing an email or phone after an import:
 * `players` are the file's rows (with their final contact info), `others` the
 * organization's players the file doesn't touch.
 */
export function contactClashes(
  players: { slug: string; name: string; email: string | null; phone: string | null }[],
  others: { slug: string; name: string; email: string | null; phone: string | null }[],
): string[] {
  const problems: string[] = [];
  for (const [kind, key] of [
    ["email", emailKey],
    ["phone number", phoneKey],
  ] as const) {
    const owner = new Map<string, string>();
    for (const o of others) {
      const k = key(kind === "email" ? o.email : o.phone);
      if (k) owner.set(k, o.name);
    }
    for (const p of players) {
      const value = kind === "email" ? p.email : p.phone;
      const k = key(value);
      if (!k) continue;
      const taken = owner.get(k);
      if (taken && taken !== p.name) problems.push(`${p.name} has the same ${kind} as ${taken} (${value}). Each player needs their own.`);
      else owner.set(k, p.name);
    }
  }
  return problems;
}
