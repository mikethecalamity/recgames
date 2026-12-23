-- A reminder when scores are still missing (Mike, Dec 23): this many hours after a person's last game of the night
alter table leagues add column scorecard_remind int not null default 18 check (scorecard_remind in (6, 12, 18, 24, 36, 48));
grant update (scorecard_remind) on leagues to authenticated;
alter table events add column scorecard_remind int check (scorecard_remind in (6, 12, 18, 24, 36, 48));

-- Claimed like a scorecard, as a kind of its own, so each person gets one a night
alter table scorecard_sends drop constraint scorecard_sends_kind_check,
  add constraint scorecard_sends_kind_check check (kind in ('team', 'ref', 'remind_team', 'remind_ref'));

-- As before, with scorecard_remind
create or replace function private.league_setting_keys() returns text[] language sql immutable as $$
  select array['sport', 'timezone', 'score_entry', 'scorecards_auto', 'scorecard_lead', 'scorecard_refs', 'scorecard_days', 'scorecard_channel',
    'scorecard_playoffs', 'scorecard_remind', 'tiebreakers', 'standings_columns', 'set_format', 'sets_per_match', 'team_count', 'period_scores', 'playoffs', 'has_refs',
    'captains_see_contact', 'captains_see_all_contacts', 'public_last_names'];
$$;

create or replace function public.create_league_from(p_org uuid, p_name text, p_slug text, p_from uuid) returns uuid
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
    scorecard_channel = l.scorecard_channel, scorecard_playoffs = l.scorecard_playoffs, scorecard_remind = l.scorecard_remind,
    tiebreakers = l.tiebreakers, standings_columns = l.standings_columns,
    set_format = l.set_format, sets_per_match = l.sets_per_match, team_count = l.team_count, period_scores = l.period_scores, has_refs = l.has_refs,
    playoffs = l.playoffs, captains_see_contact = l.captains_see_contact,
    captains_see_all_contacts = l.captains_see_all_contacts, public_last_names = l.public_last_names
  where id = lid;
  delete from league_venues where league_id = lid;
  insert into league_venues (league_id, venue_id, sort_order)
    select lid, v.id, p.n from unnest(places) with ordinality p(id, n) join venues v on v.id = p.id and v.org_id = p_org and not v.hidden;
  return lid;
end;
$$;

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
    scorecard_playoffs = coalesce(src.scorecard_playoffs, case when far then theirs.scorecard_playoffs end),
    scorecard_remind = coalesce(src.scorecard_remind, case when far then theirs.scorecard_remind end),
    scorecards_auto = src.scorecards_auto, show_captains = src.show_captains,
    schedule_rules = src.schedule_rules - 'locked', playoffs = p_playoffs
  where season_id = p_to;
end;
$$;
