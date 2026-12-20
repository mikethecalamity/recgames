"use server";

import { refresh } from "next/cache";
import { logOrgAction } from "@/lib/activity";
import { requireOrgStaff } from "@/lib/auth";
import { createPlayer, emailOwner, playerInOrg, readContact } from "@/lib/roster";
import type { FormState } from "@/lib/types";

// Players belong to the organization. Its admins and the admins of any of its leagues may change them; each action
// checks the organization's contact rule (phone or email, one of them, or both) before saving.

export async function addPlayer(orgId: string, _: FormState, fd: FormData): Promise<FormState> {
  const { org, supabase, user } = await requireOrgStaff(orgId);
  const parsed = readContact(fd, org.contact_rule);
  if ("error" in parsed) return parsed;
  const made = await createPlayer(supabase, org.id, parsed.contact);
  if ("error" in made) return made;
  await logOrgAction(org.id, user, "player_added", { detail: { player_id: made.id } });
  refresh();
  return { message: `Added ${parsed.contact.first_name} ${parsed.contact.last_name}`.trim() + "." };
}

export async function savePlayer(orgId: string, playerId: string, _: FormState, fd: FormData): Promise<FormState> {
  const { org, supabase, user } = await requireOrgStaff(orgId);
  if (!(await playerInOrg(supabase, org.id, playerId))) return { error: "That player isn't in this organization." };
  const parsed = readContact(fd, org.contact_rule);
  if ("error" in parsed) return parsed;
  const c = parsed.contact;
  if (c.email && (await emailOwner(supabase, org.id, c.email, playerId)))
    return { error: `Someone else in this organization already has the email ${c.email}.` };

  const { error } = await supabase
    .from("players")
    .update({ first_name: c.first_name, last_name: c.last_name, active: fd.get("active") === "on" })
    .eq("id", playerId)
    .eq("org_id", org.id);
  if (error) return { error: "Couldn't save the player." };
  const { error: ce } = await supabase.from("player_contacts").upsert({ player_id: playerId, email: c.email, phone: c.phone });
  if (ce)
    return {
      error:
        ce.code === "23505" ? `Someone else in this organization already has the email ${c.email}.` : "Couldn't save their contact info.",
    };
  await logOrgAction(org.id, user, "player_saved", { detail: { player_id: playerId } });
  refresh();
  return { message: "Saved." };
}
