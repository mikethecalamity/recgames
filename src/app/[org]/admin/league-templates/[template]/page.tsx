import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AutoSaveForm } from "@/components/form";
import { PrivacySettings } from "@/components/privacy-settings";
import { Card, Field, Input, Page } from "@/components/ui";
import { isUuid } from "@/lib/accounts";
import { requireOrgAdmin } from "@/lib/auth";
import { parsePlayoffs, type PlayoffConfig } from "@/lib/games/playoffs";
import { sportOf } from "@/lib/games/sports";
import { FRESH_LEAGUE } from "@/lib/league-settings";
import { loadOrg } from "@/lib/org-load";
import { textsBlocked } from "@/lib/scorecards";
import type { League } from "@/lib/types";
import { PlayoffsEditor } from "../../leagues/[league]/playoffs-editor";
import { LeagueSettings } from "../../leagues/[league]/settings/league-settings";
import { LeagueVenues } from "../../leagues/[league]/settings/league-venues";
import { loadVenues } from "../../venues/load";
import { saveTemplateName, saveTemplatePlayoffs, saveTemplatePrivacy, saveTemplateSettings, saveTemplateVenues } from "../actions";

export const metadata: Metadata = { title: "League template" };

type Props = PageProps<"/[org]/admin/league-templates/[template]">;

export default function LeagueTemplatePage(props: Props) {
  return (
    <Suspense fallback={<Page title="League template">Loading…</Page>}>
      <LeagueTemplate {...props} />
    </Suspense>
  );
}

async function LeagueTemplate({ params }: Props) {
  const { org: slug, template: id } = await params;
  const { org: found } = await loadOrg(slug);
  const { org, supabase } = await requireOrgAdmin(found.id);
  if (!org.multiple_leagues || !isUuid(id)) notFound();
  const [{ data: template }, venues, textsOff] = await Promise.all([
    supabase
      .from("league_templates")
      .select("id, name, settings, venues")
      .eq("id", id)
      .eq("org_id", org.id)
      .maybeSingle<{ id: string; name: string; settings: Partial<League> & { playoffs?: unknown }; venues: string[] }>(),
    loadVenues(supabase, org.id),
    textsBlocked(org.contact_rule),
  ]);
  if (!template) notFound();
  // The league screens' forms, on the template's copy of a league's settings
  const league = { ...FRESH_LEAGUE, ...template.settings } as League;
  let playoffs: PlayoffConfig = [];
  try {
    playoffs = parsePlayoffs(template.settings.playoffs ?? []);
  } catch {} // a stored setup that no longer parses starts over rather than breaking the page
  const sport = sportOf(league.sport);
  return (
    <Page title={template.name} back={{ href: `/${org.slug}/admin/league-templates`, label: "League templates" }}>
      <p className="text-sm text-neutral-500">
        New leagues that start from this template copy what&apos;s here. Changing it doesn&apos;t change leagues already made.
      </p>
      <Card title="Name">
        <AutoSaveForm action={saveTemplateName.bind(null, org.id, template.id)}>
          <Field label="Template name">
            <Input name="name" defaultValue={template.name} required maxLength={100} autoComplete="off" />
          </Field>
        </AutoSaveForm>
      </Card>
      <LeagueSettings league={league} textsOff={textsOff} action={saveTemplateSettings.bind(null, org.id, template.id, sport.key)} />
      <PrivacySettings action={saveTemplatePrivacy.bind(null, org.id, template.id)} values={league} org={org} />
      <LeagueVenues
        save={saveTemplateVenues.bind(null, org.id, template.id)}
        venues={venues}
        picked={template.venues}
        venuesHref={`/${org.slug}/admin/venues`}
      />
      <h2 className="text-lg font-semibold">Playoffs</h2>
      <PlayoffsEditor
        initial={playoffs}
        teamCount={league.team_count ?? null}
        sport={{ scoring: sport.scoring, set: sport.set }}
        save={saveTemplatePlayoffs.bind(null, org.id, template.id)}
      />
    </Page>
  );
}
