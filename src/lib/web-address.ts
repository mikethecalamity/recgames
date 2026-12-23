import "server-only";
import { leadsTo, type OldAddress } from "./organizations";
import { RESERVED_ORG_SLUGS } from "./reserved";
import { createAdminClient, type createClient } from "./supabase/server";
import type { FormState } from "./types";

export const MAX_ADDRESS = 60;

/** Why an organization can't have this address, or null when it's free. An organization's own old address is free to it. */
export async function orgAddressProblem(slug: string, orgId?: string): Promise<string | null> {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return "The address can only use lowercase letters, numbers and dashes.";
  if (slug.length > MAX_ADDRESS) return "That address is too long.";
  if (RESERVED_ORG_SLUGS.has(slug)) return `"${slug}" is reserved. Try another address.`;
  const db = createAdminClient();
  const [{ data: live, error }, { data: old }] = await Promise.all([
    db.from("organizations").select("id").eq("slug", slug).maybeSingle<{ id: string }>(),
    db.from("old_addresses").select("org_id").eq("slug", slug).is("league_id", null).maybeSingle<{ org_id: string }>(),
  ]);
  if (error) return "Couldn't check that address. Try again.";
  if (live && live.id === orgId) return "That's already your address.";
  if (live || (old && old.org_id !== orgId)) return `recgames.app/${slug} is already in use. Try another address.`;
  return null;
}

/** The old league and season addresses in an organization (only one, when given) that this admin can see. */
export async function oldAddresses(
  supabase: Awaited<ReturnType<typeof createClient>>,
  orgId: string,
  slug?: string,
): Promise<OldAddress[]> {
  const q = supabase
    .from("old_addresses")
    .select("slug, league_id, season_id, league:leagues(name, is_main, had_org_address), season:seasons(name)")
    .eq("org_id", orgId)
    .not("league_id", "is", null);
  const { data } = await (slug === undefined ? q : q.eq("slug", slug)).returns<OldAddress[]>();
  return data ?? [];
}

/** Asks before an address that still leads somewhere is reused, unless this very address was just confirmed. */
export async function askBeforeReuse(
  supabase: Awaited<ReturnType<typeof createClient>>,
  orgId: string,
  slug: string,
  taker: Parameters<typeof leadsTo>[2],
  fd: FormData,
): Promise<FormState> {
  if (fd.get("confirmed") === slug) return undefined;
  const name = leadsTo(await oldAddresses(supabase, orgId, slug), slug, taker);
  if (!name) return undefined;
  return {
    confirm: {
      value: slug,
      text: `You've used "${slug}" before, and old links to it still open ${name}. They'd open this ${taker.kind} instead.`,
    },
  };
}
