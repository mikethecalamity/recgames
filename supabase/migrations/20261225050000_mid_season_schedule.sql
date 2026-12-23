-- save_schedule, as before, but a season under way can be saved too. Games with a result (or postponed or cancelled) are
-- never touched: the caller leaves them out of p_matches and lists them in p_played, and the save is refused unless
-- that's exactly the games that have one now. Without p_played it's refused once there's any result, as before.
drop function public.save_schedule(uuid, jsonb, int);
create function public.save_schedule(p_event uuid, p_matches jsonb, p_version int default null, p_played uuid[] default '{}') returns int
language plpgsql security definer set search_path = public, private as $$
declare
  ev events;
  fmt set_format;
  n_sets int;
  played uuid[];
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
  select coalesce(array_agg(m.id), '{}') into played from matches m where m.event_id = p_event and m.bracket_id is null
    and (m.status <> 'scheduled' or m.result_status <> 'none' or exists (select 1 from match_sets s where s.match_id = m.id));
  if p_played is null or not (played <@ p_played and p_played <@ played) then
    raise exception 'A game got a result since this was opened' using errcode = '55000';
  end if;
  if exists (select 1 from jsonb_array_elements(p_matches) m where (m ->> 'id')::uuid = any (played)) then
    raise exception 'A game with a result can''t be changed here' using errcode = '55000';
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

  delete from matches where event_id = p_event and bracket_id is null and id <> all (played)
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
revoke all on function public.save_schedule(uuid, jsonb, int, uuid[]) from public, anon;
grant execute on function public.save_schedule(uuid, jsonb, int, uuid[]) to authenticated, service_role;
