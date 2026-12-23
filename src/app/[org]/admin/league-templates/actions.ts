"use server";

import { refresh } from "next/cache";
import { isUuid } from "@/lib/accounts";
import { logOrgAction } from "@/lib/activity";
import { requireOrgAdmin } from "@/lib/auth";
import { parsePlayoffs } from "@/lib/games/playoffs";
import { sportOf } from "@/lib/games/sports";
import { parseLeagueSettings } from "@/lib/league-settings";
import { parsePrivacy } from "@/lib/privacy";
import { text } from "@/lib/roster";
import type { FormState } from "@/lib/types";

// A league template's own page: the league screens' forms, saved on the template. Organization admins only; the
// database function checks it again.
type Change = { p_name?: string; p_settings?: object; p_venues?: string[] };

async function put(orgId: string, templateId: string, change: Change): Promise<{ error?: string }> {
  const { org, supabase, user } = await requireOrgAdmin(orgId);
  if (!isUuid(templateId)) return { error: "That template isn't available." };
  const { error } = await supabase.rpc("put_league_template", { p_org: org.id, p_template: templateId, ...change });
  if (error?.code === "PGRST202") return { error: "Almost ready: try again in a minute." };
  if (error) return { error: error.code === "P0002" ? "That template is gone." : "Couldn't save the template." };
  refresh();
  await logOrgAction(org.id, user, "league_template_changed", { detail: { changed: Object.keys(change.p_settings ?? {}) } });
  return {};
}
const said = (r: { error?: string }): FormState => (r.error ? { error: r.error } : { message: "Saved." });

export async function saveTemplateName(orgId: string, templateId: string, _: FormState, fd: FormData): Promise<FormState> {
  const name = text(fd, "name");
  if (!name) return { error: "Give the template a name." };
  if (name.length > 100) return { error: "That name is too long." };
  return said(await put(orgId, templateId, { p_name: name }));
}

/** `sport`: the template's saved one (picking another resets what depends on it). */
export async function saveTemplateSettings(
  orgId: string,
  templateId: string,
  sport: string,
  _: FormState,
  fd: FormData,
): Promise<FormState> {
  const parsed = parseLeagueSettings(fd, sportOf(sport).key);
  if ("error" in parsed) return { error: parsed.error };
  return said(await put(orgId, templateId, { p_settings: parsed.settings }));
}

export async function saveTemplatePrivacy(orgId: string, templateId: string, _: FormState, fd: FormData): Promise<FormState> {
  const values = parsePrivacy(fd, "league");
  if (!values) return { error: "Couldn't save that." };
  return said(await put(orgId, templateId, { p_settings: values }));
}

export async function saveTemplateVenues(orgId: string, templateId: string, venueIds: string[]): Promise<{ error?: string }> {
  if (!Array.isArray(venueIds) || !venueIds.every(isUuid) || new Set(venueIds).size !== venueIds.length)
    return { error: "Couldn't save that." };
  return put(orgId, templateId, { p_venues: venueIds });
}

export async function saveTemplatePlayoffs(orgId: string, templateId: string, config: unknown): Promise<{ error?: string }> {
  let playoffs;
  try {
    playoffs = parsePlayoffs(config);
  } catch (e) {
    return { error: (e as Error).message };
  }
  if (playoffs.some((b) => b.seeds.some((s) => s.kind === "team"))) return { error: "A template can't name teams. Pick seeds instead." };
  return put(orgId, templateId, { p_settings: { playoffs } });
}
