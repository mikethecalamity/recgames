/**
 * Privacy settings (organization, with league overrides) and what they let someone see. Public last names are also
 * enforced in the database (public_roster in the contact_privacy migration): keep the two in step.
 */
export type ContactShown = "phone" | "email" | "both";

export interface Privacy {
  captainsSee: ContactShown;
  /** Captains see everyone in the season, not just their team and the other captains */
  seeAll: boolean;
  publicLastNames: boolean;
}

/** The columns, on an organization or a league (null or not there yet: not set) */
export interface PrivacyColumns {
  captains_see_contact?: ContactShown | null;
  captains_see_all_contacts?: boolean | null;
  public_last_names?: boolean | null;
}

export function effectivePrivacy(org: PrivacyColumns & { multiple_leagues?: boolean }, league: PrivacyColumns): Privacy {
  // With one league its settings are the organization's
  const own: PrivacyColumns = org.multiple_leagues ? league : {};
  return {
    captainsSee: own.captains_see_contact ?? org.captains_see_contact ?? "both",
    seeAll: own.captains_see_all_contacts ?? org.captains_see_all_contacts ?? false,
    publicLastNames: own.public_last_names ?? org.public_last_names ?? false,
  };
}

/** The Privacy card's form as columns. A league's without "own" follows the organization (null). */
export function parsePrivacy(fd: FormData, level: "org" | "league"): PrivacyColumns | null {
  if (level === "league" && !fd.get("own")) return { captains_see_contact: null, captains_see_all_contacts: null, public_last_names: null };
  const see = String(fd.get("captains_see_contact"));
  const all = String(fd.get("captains_see_all_contacts"));
  if (!["phone", "email", "both"].includes(see) || !["all", "team"].includes(all)) return null;
  return {
    captains_see_contact: see as ContactShown,
    captains_see_all_contacts: all === "all",
    // A switch: absent means off
    public_last_names: fd.get("public_last_names") === "on",
  };
}

/** "Bob Rivera" → "Bob R." */
export const shortName = (first: string, last: string) => {
  const initial = last.trim().charAt(0).toUpperCase();
  return [first.trim(), initial && `${initial}.`].filter(Boolean).join(" ");
};

export interface RosterPerson {
  playerId: string;
  teamId: string;
  teamName: string;
  name: string;
  isCaptain: boolean;
}

export interface ContactViewer {
  role: "admin" | "captain" | "player" | "ref";
  playerId: string | null;
  teamId: string | null;
}

export interface VisibleContact extends RosterPerson {
  phone: string | null;
  email: string | null;
}

/** Whose contact info the viewer may see: their team first, then by team (captains first). Only captains and admins. */
export function contactPeople(viewer: ContactViewer, privacy: Privacy, roster: RosterPerson[]): RosterPerson[] {
  if (viewer.role !== "captain" && viewer.role !== "admin") return [];
  const mine = (p: RosterPerson) => Number(p.teamId === viewer.teamId);
  return roster
    .filter((p) => viewer.role === "admin" || (p.playerId !== viewer.playerId && (privacy.seeAll || p.isCaptain || mine(p))))
    .sort(
      (a, b) =>
        mine(b) - mine(a) ||
        a.teamName.localeCompare(b.teamName) ||
        Number(b.isCaptain) - Number(a.isCaptain) ||
        a.name.localeCompare(b.name),
    );
}

/** The one place contact info is cut down to what the viewer may see. */
export function contactsFor(
  viewer: ContactViewer,
  privacy: Privacy,
  roster: RosterPerson[],
  contacts: { player_id: string; phone: string | null; email: string | null }[],
): VisibleContact[] {
  const shown = viewer.role === "admin" ? "both" : privacy.captainsSee;
  const byId = new Map(contacts.map((c) => [c.player_id, c]));
  return contactPeople(viewer, privacy, roster).map((p) => ({
    ...p,
    phone: shown === "email" ? null : (byId.get(p.playerId)?.phone ?? null),
    email: shown === "phone" ? null : (byId.get(p.playerId)?.email ?? null),
  }));
}
