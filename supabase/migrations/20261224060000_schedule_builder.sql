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

-- save_schedule: makes an event's regular-season games match p_matches in one transaction. A game sent with its "id" is
-- that game, changed (it keeps its ref assignments, note, format and sets); one without is new; existing games whose id
-- isn't sent are deleted. Refused once any regular game has a result, or when p_version isn't the version the caller
-- loaded.
-- p_matches: [{ "id"?, "day_id", "round", "division_id", "court_id", "venue_id", "slot_id", "starts_at", "home_team_id",
--               "away_team_id", "format", "sets" }]; format and sets only apply to new games. A fixed format may have
-- fewer sets than the season's (a past match that ran out of time).
drop function public.save_schedule(uuid, jsonb);
create function public.save_schedule(p_event uuid, p_matches jsonb, p_version int default null) returns int
language plpgsql security definer set search_path = public, private as $$
declare
  ev events;
  fmt set_format;
  n_sets int;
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
      or (m ->> 'sets' is not null and (m ->> 'sets')::int <> n_sets
          and (fmt <> 'fixed' or (m ->> 'sets')::int not between 1 and n_sets))
  ) then
    raise exception 'The match format doesn''t fit this season''s' using errcode = '22023';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_matches) m where m ->> 'id' is not null and not exists (
      select 1 from matches x where x.id = (m ->> 'id')::uuid and x.event_id = p_event and x.bracket_id is null)
  ) or (select count(m ->> 'id') <> count(distinct m ->> 'id') from jsonb_array_elements(p_matches) m) then
    raise exception 'A game in the schedule isn''t one of this season''s' using errcode = '22023';
  end if;

  delete from matches where event_id = p_event and bracket_id is null
    and id not in (select (m ->> 'id')::uuid from jsonb_array_elements(p_matches) m where m ->> 'id' is not null);

  update matches t set
    round = (m ->> 'round')::int, division_id = (m ->> 'division_id')::uuid, court_id = (m ->> 'court_id')::uuid,
    venue_id = (m ->> 'venue_id')::uuid, slot_id = (m ->> 'slot_id')::uuid, starts_at = (m ->> 'starts_at')::timestamptz,
    day_id = (m ->> 'day_id')::uuid, home_team_id = (m ->> 'home_team_id')::uuid, away_team_id = (m ->> 'away_team_id')::uuid,
    updated_at = now()
  from jsonb_array_elements(p_matches) m
  where t.id = (m ->> 'id')::uuid
    and (t.round, t.division_id, t.court_id, t.venue_id, t.slot_id, t.starts_at, t.day_id, t.home_team_id, t.away_team_id)
      is distinct from
      ((m ->> 'round')::int, (m ->> 'division_id')::uuid, (m ->> 'court_id')::uuid,
       case when m ->> 'court_id' is null then (m ->> 'venue_id')::uuid end, (m ->> 'slot_id')::uuid, (m ->> 'starts_at')::timestamptz,
       (m ->> 'day_id')::uuid, (m ->> 'home_team_id')::uuid, (m ->> 'away_team_id')::uuid);

  insert into matches (event_id, day_id, round, division_id, court_id, venue_id, slot_id, starts_at, home_team_id, away_team_id, format, sets)
  select p_event, (m ->> 'day_id')::uuid, (m ->> 'round')::int, (m ->> 'division_id')::uuid, (m ->> 'court_id')::uuid,
    (m ->> 'venue_id')::uuid, (m ->> 'slot_id')::uuid, (m ->> 'starts_at')::timestamptz, (m ->> 'home_team_id')::uuid,
    (m ->> 'away_team_id')::uuid, fmt, coalesce((m ->> 'sets')::int, n_sets)
  from jsonb_array_elements(p_matches) m where m ->> 'id' is null;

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

-- A season's venues, as before, and a venue with games at it (no court to say so) can't be taken away either.
create or replace function public.set_event_venues(p_event uuid, p_venues uuid[], p_courts uuid[], p_weekday smallint default null) returns void
language plpgsql set search_path = public, private as $$
declare
  lg uuid := private.event_league(p_event);
  allowed uuid[] := p_courts;
  kept uuid[] := p_venues;
  parked int;
begin
  if lg is null or not private.is_league_admin(lg) then raise exception 'Only league admins can do that' using errcode = '42501'; end if;
  if exists (select 1 from unnest(p_venues) v where private.venue_org(v) is distinct from private.league_org(lg)) then
    raise exception 'Pick venues from this organization' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_courts) k join courts c on c.id = k.k where c.venue_id <> all (p_venues))
     or (select count(*) from courts where id = any (p_courts)) <> cardinality(p_courts) then
    raise exception 'Pick courts from the chosen venues' using errcode = '22023';
  end if;
  if p_weekday is not null and cardinality(p_venues) = 0 then
    allowed := array(select court_id from event_courts where event_id = p_event and weekday is null);
  end if;
  -- Only the games this list is for: a day with its own places doesn't hold back the season's, or the other way round
  if exists (
    select 1 from matches m left join event_days d on d.id = m.day_id
    where m.event_id = p_event and m.court_id is not null and m.court_id <> all (allowed)
      and case when p_weekday is not null then m.bracket_id is null and extract(dow from d.plays_on) = p_weekday
          else m.bracket_id is not null or d.id is null
            or not exists (select 1 from event_venues o where o.event_id = p_event and o.weekday = extract(dow from d.plays_on)) end
  ) then
    raise exception 'Games are already scheduled on a court you removed.' using errcode = '22023';
  end if;
  -- The same for games at a venue without courts
  if p_weekday is not null and cardinality(p_venues) = 0 then
    kept := array(select venue_id from event_venues where event_id = p_event and weekday is null);
  end if;
  select count(*) into parked from matches m left join event_days d on d.id = m.day_id
    where m.event_id = p_event and m.venue_id is not null and m.venue_id <> all (kept)
      and case when p_weekday is not null then m.bracket_id is null and extract(dow from d.plays_on) = p_weekday
          else m.bracket_id is not null or d.id is null
            or not exists (select 1 from event_venues o where o.event_id = p_event and o.weekday = extract(dow from d.plays_on)) end;
  if parked > 0 then
    raise exception '% % scheduled at a venue you removed.', parked, case when parked = 1 then 'game is' else 'games are' end
      using errcode = '22023';
  end if;
  delete from event_courts where event_id = p_event and weekday is not distinct from p_weekday and court_id <> all (p_courts);
  delete from event_venues where event_id = p_event and weekday is not distinct from p_weekday and venue_id <> all (p_venues);
  insert into event_venues (event_id, weekday, venue_id, sort_order)
    select p_event, p_weekday, v, o from unnest(p_venues) with ordinality t(v, o)
    on conflict (event_id, weekday, venue_id) do update set sort_order = excluded.sort_order;
  insert into event_courts (event_id, weekday, court_id, sort_order)
    select p_event, p_weekday, k, o from unnest(p_courts) with ordinality t(k, o)
    on conflict (event_id, weekday, court_id) do update set sort_order = excluded.sort_order;
end;
$$;
