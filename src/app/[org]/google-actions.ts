"use server";

import { refresh } from "next/cache";
import { isUuid } from "@/lib/accounts";
import { requireOrgStaff } from "@/lib/auth";
import { refreshGoogle } from "@/lib/google-content";

/** "Refresh now" on a page (or About, with no page): the latest of the Google Sheets and Docs it uses. */
export async function refreshPage(orgId: string, pageId: string | null): Promise<{ error?: string }> {
  const { org, supabase } = await requireOrgStaff(orgId);
  let source = org.about ?? "";
  if (pageId !== null) {
    if (!isUuid(pageId)) return { error: "That page is gone." };
    const { data } = await supabase.from("org_pages").select("body").eq("id", pageId).eq("org_id", org.id).maybeSingle<{ body: string }>();
    if (!data) return { error: "That page is gone." };
    source = data.body;
  }
  const result = await refreshGoogle(source);
  refresh();
  return result;
}
