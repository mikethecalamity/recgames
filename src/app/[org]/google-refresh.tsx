import { fillGoogle } from "@/lib/google-content";
import { runsOrg } from "@/lib/org-load";
import { RefreshButton } from "./refresh-button";

/** Admins only, on a page that uses a Google Sheet or Doc: get its latest version now. */
export async function GoogleRefresh({ orgId, pageId, source }: { orgId: string; pageId: string | null; source: string }) {
  if (!(await runsOrg(orgId))) return null;
  const { sources } = await fillGoogle(source);
  if (!sources.length) return null;
  const times = sources.map((s) => s.at);
  return <RefreshButton orgId={orgId} pageId={pageId} updatedAt={times.includes(null) ? null : Math.min(...(times as number[]))} />;
}
