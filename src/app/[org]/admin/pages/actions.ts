"use server";

import { refresh } from "next/cache";
import { isUuid } from "@/lib/accounts";
import { logOrgAction } from "@/lib/activity";
import { requireOrgAdmin } from "@/lib/auth";
import { MAX_PAGE_TEXT, MAX_PAGE_TITLE } from "@/lib/org-pages";
import { richText } from "@/lib/rich-text";
import { fillSheets } from "@/lib/sheet-html";
import { fetchSheet } from "@/lib/sheets";
import { slugify, uniqueSlug } from "@/lib/slug";

// An organization's own pages and its About block: organization admins only (row-level security checks again).

type Result = { error?: string };

const tooLong = (text: unknown) => typeof text !== "string" || text.length > MAX_PAGE_TEXT;
const TOO_LONG = `That's too long: ${MAX_PAGE_TEXT.toLocaleString("en-US")} characters at most.`;

/** The text as the public will see it, without saving it. */
export async function previewText(
  orgId: string,
  text: string,
): Promise<(ReturnType<typeof richText> & { problems: string[] }) | { error: string }> {
  await requireOrgAdmin(orgId);
  if (tooLong(text)) return { error: TOO_LONG };
  const { source, problems } = await fillSheets(text, fetchSheet); // straight from Google: an admin wants to see what they just changed
  return { ...richText(source), problems };
}

export async function saveAbout(orgId: string, text: string): Promise<Result> {
  const { org, supabase, user } = await requireOrgAdmin(orgId);
  if (tooLong(text)) return { error: TOO_LONG };
  const { error } = await supabase.from("organizations").update({ about: text }).eq("id", org.id);
  if (error) return { error: "Couldn't save." };
  await logOrgAction(org.id, user, "org_about_changed");
  refresh();
  return {};
}

/** Adds a page, or changes one (`id`). Its address comes from its first title and stays, so links keep working. */
export async function savePage(
  orgId: string,
  id: string | null,
  input: { title: string; body: string; parentId: string | null },
): Promise<Result> {
  const { org, supabase, user } = await requireOrgAdmin(orgId);
  const title = String(input?.title ?? "").trim();
  if (!title) return { error: "Give the page a title." };
  if (title.length > MAX_PAGE_TITLE) return { error: `Keep the title to ${MAX_PAGE_TITLE} characters.` };
  if (tooLong(input.body)) return { error: TOO_LONG };
  const { data: pages, error: loadError } = await supabase
    .from("org_pages")
    .select("id, parent_id, slug, sort_order")
    .eq("org_id", org.id)
    .returns<{ id: string; parent_id: string | null; slug: string; sort_order: number }[]>();
  if (loadError) return { error: "Couldn't save the page." };
  if (id !== null && !pages.some((p) => p.id === id)) return { error: "That page is gone. Reload and try again." };
  const parent = input.parentId || null;
  if (parent) {
    if (parent === id || !pages.some((p) => p.id === parent && !p.parent_id)) return { error: "Pick another page to put it under." };
    if (id && pages.some((p) => p.parent_id === id)) return { error: "This page has pages under it, so it can't go under another." };
  }
  const row = { title, body: input.body, parent_id: parent };
  const { error } = id
    ? await supabase.from("org_pages").update(row).eq("id", id).eq("org_id", org.id)
    : await supabase.from("org_pages").insert({
        ...row,
        org_id: org.id,
        slug: uniqueSlug(
          slugify(title) || "page",
          pages.map((p) => p.slug),
        ),
        sort_order: Math.max(0, ...pages.map((p) => p.sort_order)) + 1,
      });
  if (error) return { error: "Couldn't save the page." };
  await logOrgAction(org.id, user, "org_page_changed");
  refresh();
  return {};
}

export async function deletePage(orgId: string, id: string): Promise<Result> {
  const { org, supabase, user } = await requireOrgAdmin(orgId);
  if (!isUuid(id)) return { error: "That page is gone." };
  const { error } = await supabase.from("org_pages").delete().eq("id", id).eq("org_id", org.id);
  if (error) return { error: "Couldn't delete the page." };
  await logOrgAction(org.id, user, "org_page_deleted");
  refresh();
  return {};
}

/** The menu's order: every page's id, first to last. */
export async function reorderPages(orgId: string, ids: string[]): Promise<Result> {
  const { org, supabase } = await requireOrgAdmin(orgId);
  if (!Array.isArray(ids) || !ids.every(isUuid)) return { error: "Couldn't save the order." };
  const { error } = await supabase.rpc("reorder_org_pages", { p_ids: ids, p_org: org.id });
  if (error) return { error: "Couldn't save the order." };
  refresh();
  return {};
}
