import "server-only";

/** Emails in the SITE_ADMIN_EMAILS setting (lowercase). */
export function settingsSiteAdmins(): string[] {
  return (process.env.SITE_ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Whether this person runs the site. RecGames starts with the settings list only; RecDraft's invited
 * site admins (phone, two-step code, 24-hour logins) come over later (TODO.md).
 */
export function isSiteAdmin(user: { email?: string | null } | null): boolean {
  const email = user?.email?.toLowerCase();
  return !!email && settingsSiteAdmins().includes(email);
}
