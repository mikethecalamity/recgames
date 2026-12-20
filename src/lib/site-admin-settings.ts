/** Emails in the SITE_ADMIN_EMAILS setting (comma-separated): the founder, always a site admin, with none of the extra checks. */
export function settingsSiteAdmins(): string[] {
  return (process.env.SITE_ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/** Invited site admins log in again after this long */
export const SITE_ADMIN_LOGIN_HOURS = 24;

/** Whether a login from `lastSignIn` is too old for an invited site admin. */
export function siteAdminLoginExpired(lastSignIn: string | null | undefined, now: number): boolean {
  if (!lastSignIn) return true;
  const at = new Date(lastSignIn).getTime();
  return !Number.isFinite(at) || now - at > SITE_ADMIN_LOGIN_HOURS * 3600_000;
}
