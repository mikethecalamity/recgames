"use server";

import { redirect } from "next/navigation";
import { parseAccountName } from "@/lib/account-name";
import { requireUser } from "@/lib/auth";
import { pendingSiteAdminSetup } from "@/lib/site-admin";
import { toE164 } from "@/lib/sms";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import type { FormState } from "@/lib/types";

/** Saves an invited site admin's name (on their login) and phone number, then on to Site admin. */
export async function saveSiteAdminSetup(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(await pendingSiteAdminSetup(user))) redirect("/system");
  const name = parseAccountName(formData.get("first_name"), formData.get("last_name"));
  if ("error" in name) return { error: name.error };
  const phone = toE164(String(formData.get("phone") ?? ""));
  if (!phone) return { error: "Enter a 10-digit phone number." };

  const supabase = await createClient();
  const { error: nameError } = await supabase.auth.updateUser({ data: { first_name: name.first, last_name: name.last } });
  if (nameError) return { error: "Couldn't save your name." };
  const { error } = await createAdminClient().from("site_admins").update({ phone }).eq("email", user.email!.toLowerCase());
  if (error) return { error: "Couldn't save your phone number." };
  redirect("/system");
}
