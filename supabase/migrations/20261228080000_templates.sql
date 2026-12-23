-- Season templates: seasons no one but admins ever sees, edited like any other and copied into new ones.
alter table seasons add column is_template boolean not null default false,
  add constraint seasons_template_hidden check (not is_template or (is_private and archived_at is null and ends_on is null));

-- Now also from another of the organization's leagues, for someone who runs both: what followed that league comes along as
-- that league has it. p_playoffs then has that league's brackets too (seasonSource in src/lib/season-source.ts).
create or replace function private.copy_season_settings(p_from uuid, p_to uuid, p_playoffs jsonb) returns void
language plpgsql security definer set search_path = public, private as $$
declare
  src events%rowtype;
  theirs leagues%rowtype;
  ours leagues%rowtype;
  far boolean;
begin
  select l.* into ours from seasons s join leagues l on l.id = s.league_id where s.id = p_to;
  select e.* into src from events e where e.season_id = p_from;
  select l.* into theirs from leagues l where l.id = src.league_id;
  far := theirs.id <> ours.id;
  if theirs.id is null or theirs.org_id <> ours.org_id
    or (far and not (private.is_league_admin(theirs.id) or private.is_service_role())) then
    raise exception 'That season isn''t in one of your leagues here' using errcode = '22023';
  end if;
  if theirs.sport <> ours.sport then raise exception 'That season is for another sport' using errcode = '22023'; end if;
  update events set
    tiebreakers = coalesce(src.tiebreakers, case when far then theirs.tiebreakers end),
    standings_columns = coalesce(src.standings_columns, case when far then theirs.standings_columns end),
    score_entry = coalesce(src.score_entry, case when far then theirs.score_entry end),
    scorecard_lead = coalesce(src.scorecard_lead, case when far then theirs.scorecard_lead end),
    scorecard_refs = coalesce(src.scorecard_refs, case when far then theirs.scorecard_refs end),
    scorecard_days = coalesce(src.scorecard_days, case when far then theirs.scorecard_days end),
    scorecard_channel = coalesce(src.scorecard_channel, case when far then theirs.scorecard_channel end),
    scorecards_auto = src.scorecards_auto, show_captains = src.show_captains,
    schedule_rules = src.schedule_rules - 'locked', playoffs = p_playoffs
  where season_id = p_to;
end;
$$;

create or replace function public.create_season_from(
  p_league uuid, p_name text, p_slug text, p_starts_on date, p_ends_on date, p_from uuid, p_playoffs jsonb
) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare
  sid uuid := public.create_season(p_league, p_name, p_slug, p_starts_on, p_ends_on); -- checks who is asking
  src events%rowtype;
  theirs leagues%rowtype;
  eid uuid;
begin
  perform private.copy_season_settings(p_from, sid, p_playoffs);
  select * into src from events where season_id = p_from;
  select * into theirs from leagues where id = src.league_id and id <> p_league;
  update events set
    set_format = coalesce(src.set_format, theirs.set_format), sets_per_match = coalesce(src.sets_per_match, theirs.sets_per_match),
    weekdays = src.weekdays, regular_weeks = src.regular_weeks
  where season_id = sid returning id into eid;
  -- Its own venues in place of the league's
  delete from event_courts where event_id = eid;
  delete from event_venues where event_id = eid;
  insert into event_venues (event_id, weekday, venue_id, sort_order)
    select eid, weekday, venue_id, sort_order from event_venues where event_id = src.id;
  insert into event_courts (event_id, weekday, court_id, sort_order)
    select eid, weekday, court_id, sort_order from event_courts where event_id = src.id;
  insert into event_slots (event_id, weekday, starts_at, label, sort_order)
    select eid, weekday, starts_at, label, sort_order from event_slots where event_id = src.id;
  return sid;
end;
$$;

-- p_from: the season or template it copies, or null to start from the league's settings. Returns its address.
create function public.create_season_template(p_league uuid, p_name text, p_from uuid, p_playoffs jsonb) returns text
language plpgsql security definer set search_path = public, private as $$
declare
  slug text := 'template-' || left(replace(gen_random_uuid()::text, '-', ''), 12);
  sid uuid;
begin
  if p_from is null then sid := public.create_season(p_league, p_name, slug, null, null);
  else sid := public.create_season_from(p_league, p_name, slug, null, null, p_from, p_playoffs);
  end if;
  update seasons set is_private = true, is_template = true where id = sid;
  return slug;
end;
$$;
revoke all on function public.create_season_template(uuid, text, uuid, jsonb) from public, anon;
grant execute on function public.create_season_template(uuid, text, uuid, jsonb) to authenticated, service_role;

-- League templates: a copy of a league's settings and venues, kept by organizations with several leagues.
create table league_templates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations on delete cascade,
  name text not null check (length(trim(name)) between 1 and 100),
  settings jsonb not null,
  venues uuid[] not null default '{}',
  created_at timestamptz not null default now()
);
create index on league_templates (org_id);
alter table league_templates enable row level security;
revoke all on league_templates from anon, authenticated;
grant select, delete on league_templates to authenticated; -- only save_league_template writes one
create policy "org admins read" on league_templates for select using (private.is_org_admin(org_id));
create policy "org admins delete" on league_templates for delete using (private.is_org_admin(org_id));

create function private.league_settings(p_league uuid) returns jsonb
language sql stable security definer set search_path = public, private as $$
  select jsonb_object_agg(key, value) from leagues l, jsonb_each(to_jsonb(l)) where l.id = p_league and key = any (array[
    'sport', 'timezone', 'score_entry', 'scorecards_auto', 'scorecard_lead', 'scorecard_refs', 'scorecard_days', 'scorecard_channel',
    'tiebreakers', 'standings_columns', 'set_format', 'sets_per_match', 'team_count', 'period_scores', 'playoffs',
    'captains_see_contact', 'captains_see_all_contacts', 'public_last_names']);
$$;
revoke all on function private.league_settings(uuid) from public, anon, authenticated, service_role;

create function public.save_league_template(p_league uuid, p_name text) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare
  org uuid;
  tid uuid;
begin
  select org_id into org from leagues where id = p_league;
  if org is null or not (private.is_org_admin(org) or private.is_service_role()) then
    raise exception 'Only organization admins can save league templates' using errcode = '42501';
  end if;
  insert into league_templates (org_id, name, settings, venues)
    values (org, trim(p_name), private.league_settings(p_league),
            array(select venue_id from league_venues where league_id = p_league order by sort_order))
    returning id into tid;
  return tid;
end;
$$;
revoke all on function public.save_league_template(uuid, text) from public, anon;
grant execute on function public.save_league_template(uuid, text) to authenticated, service_role;

-- A new league with the settings and venues of a template or of another of the organization's leagues (p_from, either one's id)
create function public.create_league_from(p_org uuid, p_name text, p_slug text, p_from uuid) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare
  lid uuid := public.create_league(p_org, p_name, p_slug); -- checks who is asking
  settings jsonb;
  places uuid[];
  l leagues%rowtype;
begin
  select t.settings, t.venues into settings, places from league_templates t where t.id = p_from and t.org_id = p_org;
  if not found then
    select private.league_settings(s.id), array(select venue_id from league_venues where league_id = s.id order by sort_order)
      into settings, places from leagues s where s.id = p_from and s.org_id = p_org;
  end if;
  if settings is null then raise exception 'That template isn''t in this organization' using errcode = '22023'; end if;
  select * into l from leagues where id = lid;
  l := jsonb_populate_record(l, settings); -- anything the template doesn't know keeps its default
  update leagues set
    sport = l.sport, timezone = l.timezone, score_entry = l.score_entry, scorecards_auto = l.scorecards_auto,
    scorecard_lead = l.scorecard_lead, scorecard_refs = l.scorecard_refs, scorecard_days = l.scorecard_days,
    scorecard_channel = l.scorecard_channel, tiebreakers = l.tiebreakers, standings_columns = l.standings_columns,
    set_format = l.set_format, sets_per_match = l.sets_per_match, team_count = l.team_count, period_scores = l.period_scores,
    playoffs = l.playoffs, captains_see_contact = l.captains_see_contact,
    captains_see_all_contacts = l.captains_see_all_contacts, public_last_names = l.public_last_names
  where id = lid;
  delete from league_venues where league_id = lid;
  insert into league_venues (league_id, venue_id, sort_order)
    select lid, v.id, p.n from unnest(places) with ordinality p(id, n) join venues v on v.id = p.id and v.org_id = p_org;
  return lid;
end;
$$;
revoke all on function public.create_league_from(uuid, text, text, uuid) from public, anon;
grant execute on function public.create_league_from(uuid, text, text, uuid) to authenticated, service_role;
