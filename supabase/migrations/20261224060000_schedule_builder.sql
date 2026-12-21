-- Schedule builder: saving keeps game ids, refuses once there's a result or when someone else saved first, and checks
-- every id; games at a venue with no courts record the venue.

-- A game's venue: its court's venue when it has a court, else venue_id (a park). Only one is stored, so they can't disagree.
alter table matches add column venue_id uuid references venues on delete restrict;
create index on matches (venue_id);
grant update (venue_id) on matches to authenticated;

create function private.match_venue() returns trigger language plpgsql security definer set search_path = public, private as $$
begin
  if new.court_id is not null then
    new.venue_id := null;
  elsif new.venue_id is not null
    and private.venue_org(new.venue_id) is distinct from private.league_org(private.event_league(new.event_id)) then
    raise exception 'Pick venues from this organization' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger match_venue before insert or update of court_id, venue_id on matches
  for each row execute function private.match_venue();

-- Goes up by one with every schedule save, so a second admin's stale copy can't overwrite the first's
alter table events add column schedule_version int not null default 0;

-- save_schedule: makes an event's regular-season games match p_matches in one transaction. A game on the same night with
-- the same home and away keeps its id (and its ref assignments, note, format and sets). Refused once any regular game
-- has a result, or when p_version isn't the version the caller loaded.
-- p_matches: [{ "day_id", "round", "division_id", "court_id", "venue_id", "slot_id", "starts_at", "home_team_id",
--               "away_team_id", "format", "sets" }]; format and sets only apply to new games.
drop function public.save_schedule(uuid, jsonb);
create function public.save_schedule(p_event uuid, p_matches jsonb, p_version int default null) returns int
language plpgsql security definer set search_path = public, private as $$
declare
  ev events;
  fmt set_format;
  n_sets int;
  plan jsonb;
begin
  -- "no key update": a result being entered takes a key lock on the event and mustn't be blocked (that deadlocks)
  select * into ev from events where id = p_event for no key update;
  if ev.id is null then raise exception 'No such event' using errcode = 'P0002'; end if;
  if not (is_league_admin(ev.league_id) or is_service_role()) then
    raise exception 'Only league admins can change the schedule' using errcode = '42501';
  end if;
  if p_version is not null and p_version <> ev.schedule_version then
    raise exception 'Someone else changed the schedule' using errcode = '55000';
  end if;
  if jsonb_typeof(p_matches) is distinct from 'array' then raise exception 'Bad schedule' using errcode = '22023'; end if;

  -- Wait for any result being saved, then look
  perform 1 from matches where event_id = p_event and bracket_id is null order by id for update;
  if exists (
    select 1 from matches m where m.event_id = p_event and m.bracket_id is null
      and (m.status <> 'scheduled' or m.result_status <> 'none' or exists (select 1 from match_sets s where s.match_id = m.id))
  ) then
    raise exception 'Games already have results' using errcode = '55000';
  end if;

  select coalesce(ev.set_format, l.set_format), coalesce(ev.sets_per_match, l.sets_per_match) into fmt, n_sets
    from leagues l where l.id = ev.league_id;
  if exists (
    select 1 from jsonb_array_elements(p_matches) m
    where m ->> 'home_team_id' is null or m ->> 'away_team_id' is null or m ->> 'home_team_id' = m ->> 'away_team_id'
  ) then
    raise exception 'Every game needs two different teams' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_matches) m, lateral (values (m ->> 'home_team_id'), (m ->> 'away_team_id')) t(id)
    where not exists (select 1 from teams where id = t.id::uuid and season_id = ev.season_id)
  ) then
    raise exception 'A team in the schedule isn''t in this season' using errcode = '23503';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_matches) m where
      (m ->> 'day_id' is not null and not exists (select 1 from event_days d
         where d.id = (m ->> 'day_id')::uuid and d.event_id = p_event and not d.is_playoffs and not d.is_blackout))
      or (m ->> 'slot_id' is not null and not exists (select 1 from event_slots s
         where s.id = (m ->> 'slot_id')::uuid and s.event_id = p_event))
      or (m ->> 'court_id' is not null and not exists (select 1 from event_courts c
         where c.court_id = (m ->> 'court_id')::uuid and c.event_id = p_event))
      or (m ->> 'venue_id' is not null and not exists (select 1 from event_venues v
         where v.venue_id = (m ->> 'venue_id')::uuid and v.event_id = p_event))
      or (m ->> 'division_id' is not null and not exists (select 1 from divisions d
         where d.id = (m ->> 'division_id')::uuid and d.season_id = ev.season_id))
  ) then
    raise exception 'The schedule uses a night, time, court, venue or division that isn''t this season''s' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_matches) m
    where (m ->> 'format' is not null and (m ->> 'format')::set_format <> fmt)
      or (m ->> 'sets' is not null and (m ->> 'sets')::int <> n_sets)
  ) then
    raise exception 'The match format doesn''t fit this season''s' using errcode = '22023';
  end if;

  -- Each new game with the id of the game it replaces: same night, home and away (twice a night: in time order)
  with new as (
    select m, row_number() over (partition by m ->> 'day_id', m ->> 'home_team_id', m ->> 'away_team_id'
                                 order by (m ->> 'starts_at')::timestamptz, o) as k
    from jsonb_array_elements(p_matches) with ordinality t(m, o)
  ), old as (
    select id, day_id, home_team_id, away_team_id,
           row_number() over (partition by day_id, home_team_id, away_team_id order by starts_at, id) as k
    from matches where event_id = p_event and bracket_id is null
  )
  select coalesce(jsonb_agg(new.m || jsonb_build_object('id', old.id)), '[]') into plan
  from new left join old on old.day_id is not distinct from (new.m ->> 'day_id')::uuid
    and old.home_team_id = (new.m ->> 'home_team_id')::uuid and old.away_team_id = (new.m ->> 'away_team_id')::uuid
    and old.k = new.k;

  delete from matches where event_id = p_event and bracket_id is null
    and id not in (select (m ->> 'id')::uuid from jsonb_array_elements(plan) m where m ->> 'id' is not null);

  update matches t set
    round = (m ->> 'round')::int, division_id = (m ->> 'division_id')::uuid, court_id = (m ->> 'court_id')::uuid,
    venue_id = (m ->> 'venue_id')::uuid, slot_id = (m ->> 'slot_id')::uuid, starts_at = (m ->> 'starts_at')::timestamptz,
    updated_at = now()
  from jsonb_array_elements(plan) m
  where t.id = (m ->> 'id')::uuid
    and (t.round, t.division_id, t.court_id, t.venue_id, t.slot_id, t.starts_at) is distinct from
      ((m ->> 'round')::int, (m ->> 'division_id')::uuid, (m ->> 'court_id')::uuid,
       case when m ->> 'court_id' is null then (m ->> 'venue_id')::uuid end, (m ->> 'slot_id')::uuid, (m ->> 'starts_at')::timestamptz);

  insert into matches (event_id, day_id, round, division_id, court_id, venue_id, slot_id, starts_at, home_team_id, away_team_id, format, sets)
  select p_event, (m ->> 'day_id')::uuid, (m ->> 'round')::int, (m ->> 'division_id')::uuid, (m ->> 'court_id')::uuid,
    (m ->> 'venue_id')::uuid, (m ->> 'slot_id')::uuid, (m ->> 'starts_at')::timestamptz, (m ->> 'home_team_id')::uuid,
    (m ->> 'away_team_id')::uuid, fmt, n_sets
  from jsonb_array_elements(plan) m where m ->> 'id' is null;

  update events set schedule_version = schedule_version + 1 where id = p_event;
  insert into activity_log (league_id, event_id, user_id, action, detail)
  values (ev.league_id, p_event, (select auth.uid()), 'schedule_saved', jsonb_build_object('games', jsonb_array_length(p_matches)));
  return jsonb_array_length(p_matches);
end;
$$;
revoke all on function public.save_schedule(uuid, jsonb, int) from public, anon;
grant execute on function public.save_schedule(uuid, jsonb, int) to authenticated, service_role;

-- Season import: the same import as before, then the venue of each game that has no court. A game or playoff match
-- names it as "venue", a key in p_season.venues.
alter function public.import_season(uuid, jsonb) set schema private;
create function public.import_season(p_league uuid, p_season jsonb) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare
  sid uuid := private.import_season(p_league, p_season); -- checks who is asking
  eid uuid;
  tz text;
begin
  select id into eid from events where season_id = sid;
  select coalesce(z.name, 'UTC') into tz from leagues l left join pg_timezone_names z on z.name = l.timezone where l.id = p_league;

  with venue as (
    select v.x ->> 'key' as key, (
      select e.venue_id from event_venues e join venues n on n.id = e.venue_id
      where e.event_id = eid
        and case when v.x ->> 'id' is null then n.name = trim(v.x ->> 'name') else n.id = (v.x ->> 'id')::uuid end
      limit 1) as id
    from jsonb_array_elements(p_season -> 'venues') v(x)
  ), game as (
    select venue.id, ((g ->> 'date')::date + (g ->> 'time')::time) at time zone tz as at,
      (select t.id from teams t where t.season_id = sid and lower(t.name) = lower(g ->> 'home')) as home
    from jsonb_array_elements(p_season -> 'games') g join venue on venue.key = g ->> 'venue'
    where g ->> 'court' is null
  ), regular as (
    update matches m set venue_id = game.id from game
    where m.event_id = eid and m.bracket_id is null and m.starts_at = game.at and m.home_team_id = game.home
  )
  update matches m set venue_id = venue.id
  from jsonb_array_elements(coalesce(p_season -> 'playoffs' -> 'matches', '[]')) p join venue on venue.key = p ->> 'venue'
  where m.event_id = eid and m.bracket_key = p ->> 'key' and m.court_id is null;
  return sid;
end;
$$;
revoke all on function public.import_season(uuid, jsonb) from public, anon;
grant execute on function public.import_season(uuid, jsonb) to authenticated, service_role;
