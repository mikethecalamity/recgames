import type { SupabaseClient } from "@supabase/supabase-js";

export interface OrgVenue {
  id: string;
  name: string;
  nickname: string | null;
  address: string | null;
  notes: string | null;
  /** Not offered to new leagues and seasons; stays where it's used */
  hidden: boolean;
  courts: { id: string; name: string }[];
}

/** The organization's venues in order, each with its courts in order. */
export async function loadVenues(supabase: SupabaseClient, orgId: string): Promise<OrgVenue[]> {
  const { data } = await supabase
    .from("venues")
    .select("*, courts(id, name, sort_order)")
    .eq("org_id", orgId)
    .order("sort_order")
    .order("name")
    .returns<(OrgVenue & { courts: { id: string; name: string; sort_order: number }[] })[]>();
  return (data ?? []).map((v) => ({ ...v, hidden: !!v.hidden, courts: [...v.courts].sort((a, b) => a.sort_order - b.sort_order) }));
}

/** The venues to pick from: all but the hidden ones, and any already picked. */
export const offeredVenues = (venues: OrgVenue[], picked: string[]) => venues.filter((v) => !v.hidden || picked.includes(v.id));
