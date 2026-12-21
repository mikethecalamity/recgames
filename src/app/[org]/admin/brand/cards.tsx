import { Card } from "@/components/ui";
import { loadSponsorList } from "@/lib/sponsors";
import { createClient } from "@/lib/supabase/server";
import { LogoEditor } from "./logo-editor";
import { SponsorsEditor } from "./sponsors-editor";
import type { BrandLevel } from "./level";

export function LogoCard(props: { level: BrandLevel; id: string; logoPath: string | null; inherited?: string | null }) {
  return (
    <Card title="Logo">
      <LogoEditor {...props} />
    </Card>
  );
}

/** The organization's or a league's sponsor list. */
export async function SponsorsCard({ orgId, leagueId }: { orgId: string; leagueId: string | null }) {
  const sponsors = await loadSponsorList(await createClient(), orgId, leagueId, null);
  return (
    <Card title="Sponsors">
      <p className="text-sm text-neutral-500">
        {leagueId
          ? "Shown at the bottom of the league page and its season pages, in this order. With none here, the organization's show."
          : "Shown at the bottom of the public pages, in this order."}{" "}
        A season can use its own list instead (in its settings).
      </p>
      <SponsorsEditor level={leagueId ? "league" : "org"} id={leagueId ?? orgId} initial={sponsors} />
    </Card>
  );
}
