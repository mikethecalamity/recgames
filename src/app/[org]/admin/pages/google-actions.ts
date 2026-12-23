"use server";

import { refresh } from "next/cache";
import { requireOrgAdmin } from "@/lib/auth";
import { refreshGoogle } from "@/lib/google-content";

/** "Refresh now": the latest of every Google Sheet and Doc that About and the organization's pages use. */
export async function refreshPages(orgId: string): Promise<{ error?: string }> {
  const { org, supabase } = await requireOrgAdmin(orgId);
  const { data } = await supabase.from("org_pages").select("body").eq("org_id", org.id).returns<{ body: string }[]>();
  if (!data) return { error: "Couldn't load the pages. Try again." };
  const result = await refreshGoogle([org.about ?? "", ...data.map((p) => p.body)]);
  refresh();
  return result;
}
