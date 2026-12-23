-- A league without refs has no ref screens, choices or names (Mike, Dec 23). Who refs what is kept, for turning it back on.
alter table leagues add column has_refs boolean not null default true;
grant update (has_refs) on leagues to authenticated;

-- A hidden venue stays where it's used and imports still know it, but new leagues and seasons can't pick it
alter table venues add column hidden boolean not null default false;

-- As before, but none in a league without refs
create or replace function public.public_refs(p_season uuid)
returns table (match_id uuid, name text)
language sql stable security definer set search_path = public, private as $$
  select m.id, concat_ws(' ', nullif(btrim(p.first_name), ''),
    case
      when btrim(p.last_name) = '' then null
      when private.is_league_admin(l.id)
        or coalesce(case when o.multiple_leagues then l.public_last_names end, o.public_last_names) then btrim(p.last_name)
      else upper(left(btrim(p.last_name), 1)) || '.'
    end)
  from seasons s
  join leagues l on l.id = s.league_id
  join organizations o on o.id = l.org_id
  join events e on e.season_id = s.id
  join matches m on m.event_id = e.id
  -- The most specific rule: the game, then night and court, night, court, season. A null ref there means nobody.
  cross join lateral (
    select a.official_id from ref_assignments a
    where a.event_id = e.id and (a.match_id = m.id or (a.match_id is null
      and (a.day_id is null or a.day_id = m.day_id) and (a.court_id is null or a.court_id = m.court_id)))
    order by (a.match_id is not null) desc, (a.day_id is not null) desc, (a.court_id is not null) desc
    limit 1
  ) r
  join officials f on f.id = r.official_id
  join players p on p.id = f.player_id
  where s.id = p_season and l.has_refs and private.season_visible(s.id) and m.status not in ('cancelled', 'postponed')
  order by m.id; -- the reader pages through it
$$;

-- What a league template keeps
create function private.league_setting_keys() returns text[] language sql immutable as $$
  select array['sport', 'timezone', 'score_entry', 'scorecards_auto', 'scorecard_lead', 'scorecard_refs', 'scorecard_days', 'scorecard_channel',
    'scorecard_playoffs', 'tiebreakers', 'standings_columns', 'set_format', 'sets_per_match', 'team_count', 'period_scores', 'playoffs', 'has_refs',
    'captains_see_contact', 'captains_see_all_contacts', 'public_last_names'];
$$;
create or replace function private.league_settings(p_league uuid) returns jsonb
language sql stable security definer set search_path = public, private as $$
  select jsonb_object_agg(key, value) from leagues l, jsonb_each(to_jsonb(l))
    where l.id = p_league and key = any (private.league_setting_keys());
$$;

-- As before, with has_refs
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
    scorecard_channel = l.scorecard_channel, scorecard_playoffs = l.scorecard_playoffs, tiebreakers = l.tiebreakers, standings_columns = l.standings_columns,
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

-- A league template made from nothing (p_template null), or changed: whatever is left out stays as it was
create function public.put_league_template(p_org uuid, p_template uuid, p_name text default null, p_settings jsonb default '{}', p_venues uuid[] default null)
returns uuid language plpgsql security definer set search_path = public, private as $$
declare
  kept jsonb;
  tid uuid := p_template;
begin
  if not (private.is_org_admin(p_org) or private.is_service_role()) then
    raise exception 'Only organization admins can change league templates' using errcode = '42501';
  end if;
  if jsonb_typeof(p_settings) is distinct from 'object' then raise exception 'Bad settings' using errcode = '22023'; end if;
  select coalesce(jsonb_object_agg(key, value), '{}') into kept from jsonb_each(p_settings) where key = any (private.league_setting_keys());
  perform jsonb_populate_record(null::leagues, kept); -- each value fits its column
  if exists (select 1 from unnest(p_venues) v where not exists (select 1 from venues where id = v and org_id = p_org)) then
    raise exception 'Pick venues from this organization' using errcode = '22023';
  end if;
  if tid is null then
    insert into league_templates (org_id, name, settings, venues) values (p_org, trim(p_name), kept, coalesce(p_venues, '{}')) returning id into tid;
  else
    update league_templates set name = coalesce(trim(p_name), name), settings = settings || kept, venues = coalesce(p_venues, venues)
      where id = p_template and org_id = p_org;
    if not found then raise exception 'That template isn''t in this organization' using errcode = 'P0002'; end if;
  end if;
  return tid;
end;
$$;
revoke all on function public.put_league_template(uuid, uuid, text, jsonb, uuid[]) from public, anon;
grant execute on function public.put_league_template(uuid, uuid, text, jsonb, uuid[]) to authenticated, service_role;
