"use server";

import { refresh } from "next/cache";
import { logOrgAction } from "@/lib/activity";
import { isUuid } from "@/lib/accounts";
import { requireOrgAdmin } from "@/lib/auth";
import type { FieldType } from "@/lib/types";

const TYPES: FieldType[] = ["number", "text", "choice"];

/** Creates (no id) or updates one of the organization's custom player fields. Org admins only. */
export async function saveCustomField(
  orgId: string,
  input: { id?: string; name: string; type: FieldType; options: string[]; sortable?: boolean },
): Promise<{ id?: string; error?: string }> {
  const { org, supabase, user } = await requireOrgAdmin(orgId);
  if (input.id !== undefined && !isUuid(input.id)) return { error: "Field not found." };

  const name = String(input.name ?? "").trim();
  const type = TYPES.includes(input.type) ? input.type : "text";
  const options =
    type === "choice" && Array.isArray(input.options) ? [...new Set(input.options.map((o) => String(o).trim()).filter(Boolean))] : [];
  if (!name) return { error: "Name the field." };
  if (name.length > 60 || options.some((o) => o.length > 60) || options.length > 50) return { error: "That's too long." };
  if (type === "choice" && options.length < 2) return { error: "Add at least 2 choices." };

  const row = { name, type, options, sortable: !!input.sortable };
  let result;
  if (input.id) {
    result = await supabase
      .from("custom_fields")
      .update(row)
      .eq("id", input.id)
      .eq("org_id", org.id)
      .select("id")
      .maybeSingle<{ id: string }>();
    if (!result.error && !result.data) return { error: "Field not found." };
  } else {
    const { data: last } = await supabase
      .from("custom_fields")
      .select("sort_order")
      .eq("org_id", org.id)
      .order("sort_order", { ascending: false })
      .limit(1)
      .maybeSingle<{ sort_order: number }>();
    result = await supabase
      .from("custom_fields")
      .insert({ ...row, org_id: org.id, sort_order: (last?.sort_order ?? 0) + 1 })
      .select("id")
      .single<{ id: string }>();
  }
  if (result.error) return { error: result.error.code === "23505" ? `There's already a field called ${name}.` : "Couldn't save." };
  await logOrgAction(org.id, user, "custom_field_saved", { detail: { name } });
  refresh();
  return { id: result.data!.id };
}

export async function deleteCustomField(orgId: string, id: string): Promise<{ error?: string }> {
  const { org, supabase, user } = await requireOrgAdmin(orgId);
  if (!isUuid(id)) return { error: "Field not found." };
  const { error } = await supabase.from("custom_fields").delete().eq("id", id).eq("org_id", org.id);
  if (error) return { error: "Couldn't delete that field." };
  await logOrgAction(org.id, user, "custom_field_deleted", { detail: { id } });
  refresh();
  return {};
}
