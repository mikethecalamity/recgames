import { Card } from "@/components/ui";
import { loadSponsorList } from "@/lib/sponsors";
import { createClient } from "@/lib/supabase/server";
import type { League } from "@/lib/types";
import { LogoEditor } from "./logo-editor";
import { SponsorModes } from "./sponsor-modes";
import { SponsorsEditor } from "./sponsors-editor";
import type { BrandLevel } from "./level";

export function LogoCard(props: { level: BrandLevel; id: string; logoPath: string | null; inherited?: string | null }) {
  return (
    <Card title="Logo">
      <LogoEditor {...props} />
    </Card>
  );
}

/** The organization's sponsor list, or (with `league`) what a league does with it. */
export async function SponsorsCard({ orgId, league }: { orgId: string; league?: League }) {
  const sponsors = await loadSponsorList(await createClient(), orgId, league?.id ?? null, null);
  return (
    <Card title="Sponsors">
      <p className="text-sm text-neutral-500">
        {league
          ? "Shown at the bottom of the league page and its season pages. A season can change it in its settings."
          : "Shown at the bottom of the public pages, in this order. A league or season can use its own list instead (in its settings)."}
      </p>
      {league ? (
        <SponsorModes level="league" id={league.id} mode={league.sponsors_mode ?? "org"} initial={sponsors} />
      ) : (
        <SponsorsEditor level="org" id={orgId} initial={sponsors} />
      )}
    </Card>
  );
}
