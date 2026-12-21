-- Import a season from files (a past one, or one half played) in one transaction: everything below saves, or nothing
-- does. It works through the same functions the admin screens use. p_season is built by src/lib/season-import.ts:
--   { name, slug, starts_on, ends_on, weekdays, weeks, format, sets, nights: [{plays_on, blackout}],
--     slots: [{weekday, times}], venues: [{key, id?, name, address}], courts: [{key, venue, id?, name}],
--     places: [{weekday, venues: [key], courts: [key]}], teams: (as import_teams),
--     games: [{date, time, court?, home, away, status, sets: [{home, away}], forfeit_winner?}],
--     playoffs?: { brackets, matches (as save_brackets takes them, with team names and court keys in the id fields),
--                  results: [{key, status, sets, forfeit_winner?}] in playing order, expected: [{key, home, away}] } }
create function public.import_season(p_league uuid, p_season jsonb) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare
  org uuid;
  tz text;
  sid uuid;
  eid uuid;
  vid uuid;
  cid uuid;
  mid uuid;
  x jsonb;
  k text;
  venue_ids jsonb := '{}';
  court_ids jsonb := '{}';
  team_ids jsonb;
  schedule jsonb := '[]';
  ids uuid[];
  crts uuid[];
  day smallint;
  d date;
  at timestamptz;
  home uuid;
  away uuid;
  po jsonb := p_season -> 'playoffs';
  bracket_games jsonb := '[]';
begin
  if not private.is_league_admin(p_league) then
    raise exception 'Only league admins can import a season' using errcode = '42501';
  end if;
  select l.org_id, coalesce(z.name, 'UTC') into org, tz
    from leagues l left join pg_timezone_names z on z.name = l.timezone where l.id = p_league;
  if org is null then raise exception 'No such league' using errcode = 'P0002'; end if;

  if exists (
    select 1 from unnest(array['nights', 'slots', 'venues', 'courts', 'places', 'teams', 'games']) n(key)
    where jsonb_typeof(p_season -> n.key) is distinct from 'array'
  ) then
    raise exception 'That import is incomplete' using errcode = '22023';
  end if;
  if jsonb_array_length(p_season -> 'games') not between 1 and 1000
    or jsonb_array_length(p_season -> 'teams') > 100
    or jsonb_array_length(p_season -> 'nights') > 370
    or jsonb_array_length(p_season -> 'slots') > 8 or jsonb_array_length(p_season -> 'places') > 8
    or jsonb_array_length(p_season -> 'venues') > 20 or jsonb_array_length(p_season -> 'courts') > 60
    or (select coalesce(sum(jsonb_array_length(coalesce(t -> 'players', '[]'))), 0) from jsonb_array_elements(p_season -> 'teams') t) > 1500
    or length(p_season ->> 'name') > 100 or length(p_season ->> 'slug') > 100
    or exists (select 1 from jsonb_array_elements(p_season -> 'teams') t
               where length(t ->> 'name') > 100 or length(t ->> 'division') > 100)
    or exists (select 1 from jsonb_array_elements(p_season -> 'teams') t, jsonb_array_elements(coalesce(t -> 'players', '[]')) p
               where length(p ->> 'first_name') > 80 or length(p ->> 'last_name') > 80)
    or exists (select 1 from jsonb_array_elements(p_season -> 'slots') s where jsonb_array_length(s -> 'times') > 48)
    or exists (select 1 from jsonb_array_elements(p_season -> 'places') s
               where jsonb_array_length(s -> 'venues') > 20 or jsonb_array_length(s -> 'courts') > 60) then
    raise exception 'That import is too big' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_season -> 'slots') s group by s ->> 'weekday' having count(*) > 1)
    or exists (select 1 from jsonb_array_elements(p_season -> 'places') s group by s ->> 'weekday' having count(*) > 1) then
    raise exception 'A day of the week is listed twice' using errcode = '22023';
  end if;
  if jsonb_typeof(po) = 'object' then
    if jsonb_typeof(po -> 'brackets') is distinct from 'array' or jsonb_typeof(po -> 'matches') is distinct from 'array'
      or jsonb_typeof(po -> 'results') is distinct from 'array' or jsonb_typeof(po -> 'expected') is distinct from 'array' then
      raise exception 'That import is incomplete' using errcode = '22023';
    end if;
    if jsonb_array_length(po -> 'brackets') > 12 or jsonb_array_length(po -> 'matches') > 800
      or jsonb_array_length(po -> 'results') > jsonb_array_length(po -> 'matches')
      or jsonb_array_length(po -> 'expected') <> jsonb_array_length(po -> 'matches') then
      raise exception 'That import is too big' using errcode = '22023';
    end if;
  end if;
  if p_season ->> 'slug' = 'import' then raise exception 'That address is kept for the site' using errcode = '22023'; end if;

  -- New venues and courts are the organization's, so only its admins add them
  if exists (select 1 from jsonb_array_elements((p_season -> 'venues') || (p_season -> 'courts')) v where v ->> 'id' is null)
     and not private.is_org_admin(org) then
    raise exception 'Only organization admins can add venues and courts' using errcode = '42501';
  end if;

  sid := public.create_season(p_league, p_season ->> 'name', p_season ->> 'slug',
                              (p_season ->> 'starts_on')::date, (p_season ->> 'ends_on')::date);
  select id into eid from events where season_id = sid;

  for x in select * from jsonb_array_elements(p_season -> 'venues') loop
    vid := (x ->> 'id')::uuid;
    if vid is null then
      vid := public.save_venue(org, null, x ->> 'name', x ->> 'address', null, '[]');
    elsif not exists (select 1 from venues where id = vid and org_id = org) then
      raise exception 'Pick venues from this organization' using errcode = '22023';
    end if;
    venue_ids := venue_ids || jsonb_build_object(x ->> 'key', vid);
  end loop;

  for x in select * from jsonb_array_elements(p_season -> 'courts') loop
    vid := (venue_ids ->> (x ->> 'venue'))::uuid;
    cid := (x ->> 'id')::uuid;
    if cid is null then
      if vid is null or length(trim(coalesce(x ->> 'name', ''))) not between 1 and 60 then
        raise exception 'Every court needs a venue and a name' using errcode = '22023';
      end if;
      insert into courts (venue_id, name, sort_order)
        values (vid, trim(x ->> 'name'), (select coalesce(max(sort_order), 0) + 1 from courts where venue_id = vid))
        returning id into cid;
    elsif not exists (select 1 from courts where id = cid and venue_id = vid) then
      raise exception 'Pick courts from the chosen venues' using errcode = '22023';
    end if;
    court_ids := court_ids || jsonb_build_object(x ->> 'key', cid);
  end loop;

  for x in select * from jsonb_array_elements(p_season -> 'places') loop
    ids := array(select (venue_ids ->> v)::uuid from jsonb_array_elements_text(x -> 'venues') with ordinality t(v, o) order by o);
    crts := array(select (court_ids ->> v)::uuid from jsonb_array_elements_text(x -> 'courts') with ordinality t(v, o) order by o);
    if array_position(ids, null) is not null or array_position(crts, null) is not null then
      raise exception 'A venue or court is missing' using errcode = '22023';
    end if;
    perform public.set_event_venues(eid, ids, crts, (x ->> 'weekday')::smallint);
  end loop;

  for x in select * from jsonb_array_elements(p_season -> 'slots') loop
    perform public.save_event_slots(eid,
      (select coalesce(jsonb_agg(jsonb_build_object('starts_at', v) order by o), '[]')
       from jsonb_array_elements_text(x -> 'times') with ordinality t(v, o)),
      (x ->> 'weekday')::smallint);
  end loop;

  if jsonb_array_length(p_season -> 'weekdays') > 7 then raise exception 'Too many game days' using errcode = '22023'; end if;
  perform public.save_event_nights(eid, (p_season ->> 'starts_on')::date, (p_season ->> 'ends_on')::date, 7, p_season -> 'nights');
  update events set
    weekdays = array(select v::smallint from jsonb_array_elements_text(p_season -> 'weekdays') v),
    regular_weeks = (p_season ->> 'weeks')::int,
    set_format = (p_season ->> 'format')::set_format,
    sets_per_match = (p_season ->> 'sets')::int
  where id = eid;

  perform public.import_teams(sid, p_season -> 'teams');
  select coalesce(jsonb_object_agg(lower(name), id), '{}') into team_ids from teams where season_id = sid;

  for x in select * from jsonb_array_elements(p_season -> 'games') loop
    d := (x ->> 'date')::date;
    day := extract(dow from d);
    home := (team_ids ->> lower(x ->> 'home'))::uuid;
    away := (team_ids ->> lower(x ->> 'away'))::uuid;
    cid := (court_ids ->> (x ->> 'court'))::uuid;
    if home is null or away is null then raise exception 'A game names a team that isn''t in the season' using errcode = '23503'; end if;
    if x ->> 'court' is not null and cid is null then raise exception 'A game is on a court that isn''t listed' using errcode = '22023'; end if;
    if not exists (select 1 from event_days where event_id = eid and plays_on = d and not is_blackout) then
      raise exception 'A game isn''t on one of the season''s nights' using errcode = '22023';
    end if;
    schedule := schedule || jsonb_build_array(jsonb_build_object(
      'day_id', (select id from event_days where event_id = eid and plays_on = d),
      'round', (select count(distinct date_trunc('week', plays_on + 1)) from event_days
                where event_id = eid and not is_blackout and date_trunc('week', plays_on + 1) <= date_trunc('week', d + 1)),
      'division_id', (select h.division_id from teams h join teams a on a.division_id = h.division_id where h.id = home and a.id = away),
      'court_id', cid,
      'slot_id', (select id from event_slots where event_id = eid and starts_at = (x ->> 'time')::time
                  and weekday is not distinct from
                    case when exists (select 1 from event_slots where event_id = eid and weekday = day) then day end),
      'starts_at', (d + (x ->> 'time')::time) at time zone tz,
      'home_team_id', home,
      'away_team_id', away,
      'format', p_season ->> 'format',
      -- A match that ran out of time counts the sets it played
      'sets', case when x ->> 'sets_played' is null then (p_season ->> 'sets')::int
                   when p_season ->> 'format' = 'fixed' and (x ->> 'sets_played')::int between 1 and (p_season ->> 'sets')::int - 1
                     then (x ->> 'sets_played')::int end));
  end loop;
  perform public.save_schedule(eid, schedule);

  -- Results go in the way an admin enters them (confirmed, with the match's totals). A team is in one game at a time.
  for x in select * from jsonb_array_elements(p_season -> 'games') loop
    continue when coalesce(x ->> 'status', 'scheduled') = 'scheduled';
    at := ((x ->> 'date')::date + (x ->> 'time')::time) at time zone tz;
    select id into strict mid from matches
      where event_id = eid and starts_at = at and home_team_id = (team_ids ->> lower(x ->> 'home'))::uuid;
    k := x ->> 'status';
    perform public.save_match_result(mid, x -> 'sets', k::match_status, (x ->> 'forfeit_winner')::match_side);
    if k = 'final' and not exists (select 1 from matches where id = mid and status = 'final') then
      raise exception 'A final score doesn''t finish its match' using errcode = '22023';
    end if;
  end loop;

  -- The playoffs: the league's brackets with their seeds, dates and courts, then the scores in the order played
  if jsonb_typeof(po) = 'object' then
    for x in select * from jsonb_array_elements(po -> 'matches') loop
      home := (team_ids ->> lower(x ->> 'home_team_id'))::uuid;
      away := (team_ids ->> lower(x ->> 'away_team_id'))::uuid;
      cid := (court_ids ->> (x ->> 'court_id'))::uuid;
      if (x ->> 'home_team_id' is not null and home is null) or (x ->> 'away_team_id' is not null and away is null)
        or (x ->> 'court_id' is not null and cid is null) then
        raise exception 'A playoff game names a team or court that isn''t in the season' using errcode = '23503';
      end if;
      bracket_games := bracket_games || jsonb_build_array(x
        || jsonb_build_object('home_team_id', home, 'away_team_id', away, 'court_id', cid, 'day_id', null, 'slot_id', null,
                              'division_id', null, 'starts_at', null));
      if x ->> 'plays_on' is not null then
        insert into event_days (event_id, plays_on, is_playoffs) values (eid, (x ->> 'plays_on')::date, true)
          on conflict (event_id, plays_on) do nothing;
      end if;
    end loop;
    perform public.save_brackets(eid, po -> 'brackets', bracket_games);
    for x in select * from jsonb_array_elements(po -> 'results') loop
      select id into strict mid from matches where event_id = eid and bracket_key = x ->> 'key';
      perform public.save_match_result(mid, x -> 'sets', (x ->> 'status')::match_status, (x ->> 'forfeit_winner')::match_side);
      if not exists (select 1 from matches where id = mid and winner_team_id is not null) then
        raise exception 'A playoff score doesn''t finish its match' using errcode = '22023';
      end if;
    end loop;
    if exists (
      select 1 from jsonb_array_elements(po -> 'expected') e
      left join matches m on m.event_id = eid and m.bracket_key = e ->> 'key'
      where m.id is null
        -- a name that isn't a team would read as an empty seat
        or (e ->> 'home' is not null and team_ids ->> lower(e ->> 'home') is null)
        or (e ->> 'away' is not null and team_ids ->> lower(e ->> 'away') is null)
        or m.home_team_id is distinct from (team_ids ->> lower(e ->> 'home'))::uuid
        or m.away_team_id is distinct from (team_ids ->> lower(e ->> 'away'))::uuid
    ) or (select count(distinct e ->> 'key') from jsonb_array_elements(po -> 'expected') e)
         <> (select count(*) from matches where event_id = eid and bracket_id is not null) then
      raise exception 'The brackets didn''t come out as the file has them' using errcode = '22023';
    end if;
  end if;

  -- One line in the activity log, not one per game
  delete from activity_log where event_id = eid;
  insert into activity_log (league_id, event_id, user_id, action, detail)
  values (p_league, eid, (select auth.uid()), 'season_imported',
          jsonb_build_object('season_id', sid, 'teams', jsonb_array_length(p_season -> 'teams'),
                             'games', jsonb_array_length(p_season -> 'games')));

  -- A season that's over goes straight to Past seasons; unarchiving keeps it out, as for any season
  if (p_season ->> 'ends_on')::date < (now() at time zone tz)::date then
    update seasons set archived_at = now() where id = sid;
    update events set status = 'complete' where id = eid;
  else
    update events set status = case when exists (select 1 from matches where event_id = eid and result_status <> 'none')
                                    then 'playing'::event_status else 'scheduled' end
    where id = eid;
  end if;
  return sid;
end;
$$;

revoke all on function public.import_season(uuid, jsonb) from public, anon;
grant execute on function public.import_season(uuid, jsonb) to authenticated, service_role;
