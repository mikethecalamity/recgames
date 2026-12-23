-- Playoff games moved by hand on the Playoffs page (Mike, Dec 23). They keep their place when the playoffs are saved
-- again, until they're reset to where the settings put them.
alter table matches add column moved boolean not null default false;

/**
 * p_moves: [{"id": game, "plays_on": date or null, "time": "18:30" or null, "court_id": court or null, "moved": by hand,
 * or false for a reset}]. Only playoff games without a score. Returns how many moved.
 */
create function public.move_playoff_games(p_event uuid, p_moves jsonb) returns int
language plpgsql security definer set search_path = public, private as $$
declare
  ev events;
  tz text;
  n int;
begin
  select * into ev from events where id = p_event for update;
  if ev.id is null then raise exception 'No such event' using errcode = 'P0002'; end if;
  if not (is_league_admin(ev.league_id) or is_service_role()) then
    raise exception 'Only league admins can change the playoffs' using errcode = '42501';
  end if;
  if exists (select 1 from seasons where id = ev.season_id and archived_at is not null) then
    raise exception 'Unarchive the season to change its playoffs' using errcode = '55000';
  end if;
  if jsonb_typeof(p_moves) is distinct from 'array' or jsonb_array_length(p_moves) = 0
     or (select count(*) <> count(distinct x ->> 'id') or bool_or((x ->> 'plays_on' is null) <> (x ->> 'time' is null))
         from jsonb_array_elements(p_moves) x) then
    raise exception 'Pick a date and a time' using errcode = '22023';
  end if;
  -- Wait for any result being saved, then look
  perform 1 from matches where event_id = p_event order by id for update;
  if exists (select 1 from jsonb_array_elements(p_moves) x where not exists (
      select 1 from matches m where m.id = (x ->> 'id')::uuid and m.event_id = p_event and m.bracket_id is not null)) then
    raise exception 'The playoffs changed since this was opened. Reload the page.' using errcode = '55000';
  end if;
  if exists (select 1 from jsonb_array_elements(p_moves) x where not private.can_move((x ->> 'id')::uuid)) then
    raise exception 'A game with a score, or one that''s off, can''t be moved' using errcode = '55000';
  end if;
  if exists (select 1 from jsonb_array_elements(p_moves) x where x ->> 'court_id' is not null
      and not exists (select 1 from event_courts c where c.event_id = p_event and c.court_id = (x ->> 'court_id')::uuid)) then
    raise exception 'That venue isn''t one of this season''s' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_moves) x join event_days d on d.event_id = p_event and d.plays_on = (x ->> 'plays_on')::date
             where not d.is_playoffs or d.is_blackout) then
    raise exception 'That date is a regular-season night or a skipped one. Pick another date.' using errcode = '22023';
  end if;

  select timezone into tz from leagues where id = ev.league_id;
  insert into event_days (event_id, plays_on, is_playoffs)
    select distinct p_event, (x ->> 'plays_on')::date, true from jsonb_array_elements(p_moves) x where x ->> 'plays_on' is not null
    on conflict (event_id, plays_on) do nothing;
  update matches m set
    day_id = (select d.id from event_days d where d.event_id = p_event and d.plays_on = (x ->> 'plays_on')::date),
    starts_at = ((x ->> 'plays_on') || ' ' || (x ->> 'time'))::timestamp at time zone tz,
    court_id = (x ->> 'court_id')::uuid,
    moved = coalesce((x ->> 'moved')::boolean, true),
    -- A postponed game has its new date now
    status = case when m.if_necessary then m.status else 'scheduled' end,
    updated_at = now()
  from jsonb_array_elements(p_moves) x
  where m.id = (x ->> 'id')::uuid;
  get diagnostics n = row_count;
  -- The page checks that games it waits for are over (it knows how long they last); this holds the order whatever happens
  if exists (select 1 from matches f join matches g on g.id in (f.winner_to, f.loser_to)
             where f.event_id = p_event and f.starts_at >= g.starts_at
               and exists (select 1 from jsonb_array_elements(p_moves) x where (x ->> 'id')::uuid in (f.id, g.id))) then
    raise exception 'A game can''t start before one its teams come from' using errcode = '22023';
  end if;
  if exists (select 1 from matches a join matches b on b.event_id = a.event_id and b.court_id = a.court_id and b.starts_at = a.starts_at and b.id <> a.id
             where a.event_id = p_event and a.status <> 'cancelled' and b.status <> 'cancelled'
               and exists (select 1 from jsonb_array_elements(p_moves) x where (x ->> 'id')::uuid = a.id)) then
    raise exception 'Another game is at that venue then' using errcode = '22023';
  end if;
  delete from event_days d where d.event_id = p_event and d.is_playoffs and not d.is_blackout
    and not exists (select 1 from matches m where m.day_id = d.id);
  return n;
end;
$$;
revoke all on function public.move_playoff_games(uuid, jsonb) from public, anon;
grant execute on function public.move_playoff_games(uuid, jsonb) to authenticated, service_role;

-- As before, and games moved by hand stay where they were put while their bracket has the same games
create or replace function public.save_season_playoffs(p_event uuid, p_config jsonb, p_brackets jsonb, p_matches jsonb) returns int
language plpgsql security definer set search_path = public, private as $$
declare
  ev events;
  n int;
  kept jsonb;
begin
  select * into ev from events where id = p_event for update;
  if ev.id is null then raise exception 'No such event' using errcode = 'P0002'; end if;
  if not (is_league_admin(ev.league_id) or is_service_role()) then
    raise exception 'Only league admins can set up playoffs' using errcode = '42501';
  end if;
  if exists (select 1 from seasons where id = ev.season_id and archived_at is not null) then
    raise exception 'Unarchive the season to change its playoffs' using errcode = '55000';
  end if;
  if p_config is not null and jsonb_typeof(p_config) <> 'array' then raise exception 'Bad playoffs' using errcode = '22023'; end if;
  if jsonb_typeof(p_brackets) is distinct from 'array' or jsonb_typeof(p_matches) is distinct from 'array' then raise exception 'Bad playoffs' using errcode = '22023'; end if;
  if exists (select 1 from matches where event_id = p_event and bracket_id is not null and result_status <> 'none') then
    raise exception 'Playoff games already have scores. Clear them before changing the playoffs.' using errcode = '55000';
  end if;

  insert into event_days (event_id, plays_on, is_playoffs)
    select distinct p_event, (m ->> 'plays_on')::date, true from jsonb_array_elements(p_matches) m where m ->> 'plays_on' is not null
    on conflict (event_id, plays_on) do nothing;
  -- A regular night with games stays a regular night: playoff games can't share it (it would lose the "has games" guard)
  if exists (select 1 from jsonb_array_elements(p_matches) m join event_days d on d.event_id = p_event and d.plays_on = (m ->> 'plays_on')::date
             where not d.is_playoffs) then
    raise exception 'A playoff date is a regular-season night or a skipped one. Pick another date, or change that week first.' using errcode = '22023';
  end if;
  select jsonb_agg(jsonb_build_object('key', m.bracket_key, 'day_id', m.day_id, 'starts_at', m.starts_at, 'court_id', m.court_id)) into kept
    from matches m join brackets b on b.id = m.bracket_id
    where m.event_id = p_event and m.moved
      and (select array_agg(o.bracket_key order by o.bracket_key) from matches o where o.bracket_id = b.id)
        = (select array_agg(x ->> 'key' order by x ->> 'key') from jsonb_array_elements(p_matches) x where x ->> 'bracket' = b.key);
  n := save_brackets(p_event, p_brackets, p_matches);
  update matches m set
    moved = true,
    day_id = (k ->> 'day_id')::uuid,
    starts_at = (k ->> 'starts_at')::timestamptz,
    -- A venue taken off the season since gives way to the usual one
    court_id = case when k ->> 'court_id' is null or exists (
      select 1 from event_courts c where c.event_id = p_event and c.court_id = (k ->> 'court_id')::uuid
    ) then (k ->> 'court_id')::uuid else m.court_id end
  from jsonb_array_elements(coalesce(kept, '[]')) k
  where m.event_id = p_event and m.bracket_key = k ->> 'key';
  delete from event_days d where d.event_id = p_event and d.is_playoffs and not d.is_blackout
    and not exists (select 1 from matches m where m.day_id = d.id);
  update events set playoffs = p_config where id = p_event;
  return n;
end;
$$;

-- As before, and each playoff date's own start time goes along with it
create or replace function public.change_night(
  p_event uuid,
  p_version int,
  p_moves jsonb default '[]',
  p_skip boolean default false,
  p_playoff_days int default 0,
  p_cancel uuid default null
) returns int
language plpgsql security definer set search_path = public, private as $$
declare
  ev events;
  lg leagues;
  mv record;
  d event_days;
  new_day uuid;
  was_dow smallint;
  dow smallint;
  n int := 0;
  k int;
begin
  select * into ev from events where id = p_event for no key update;
  if ev.id is null then raise exception 'No such event' using errcode = 'P0002'; end if;
  if not is_league_admin(ev.league_id) then
    raise exception 'Only league admins can change the schedule' using errcode = '42501';
  end if;
  if exists (select 1 from seasons where id = ev.season_id and archived_at is not null) then
    raise exception 'Unarchive the season to change its schedule' using errcode = '55000';
  end if;
  if p_version is distinct from ev.schedule_version then
    raise exception 'The schedule changed since this was opened. Reload the page.' using errcode = '55000';
  end if;
  if jsonb_typeof(p_moves) is distinct from 'array' or (p_cancel is null) = (jsonb_array_length(p_moves) = 0) then
    raise exception 'Pick what to change' using errcode = '22023';
  end if;
  select * into lg from leagues where id = ev.league_id;
  -- Wait for any result being saved, then look
  perform 1 from matches where event_id = p_event order by id for update;

  if p_cancel is not null then
    if not exists (select 1 from event_days where id = p_cancel and event_id = p_event and not is_playoffs) then
      raise exception 'Only a regular-season night can be cancelled' using errcode = '22023';
    end if;
    update matches set status = 'cancelled', updated_at = now()
      where event_id = p_event and day_id = p_cancel and private.can_move(id);
    get diagnostics n = row_count;
  end if;

  if (select count(*) <> count(distinct x ->> 'to') or count(*) <> count(distinct x ->> 'id') from jsonb_array_elements(p_moves) x) then
    raise exception 'Two nights can''t be on one date' using errcode = '22023';
  end if;
  -- Latest first, so each lands on a date the one before it has left
  for mv in
    select (x ->> 'id')::uuid as id, (x ->> 'from')::date as was, (x ->> 'to')::date as day
    from jsonb_array_elements(p_moves) x order by (x ->> 'from')::date desc
  loop
    select * into d from event_days where id = mv.id and event_id = p_event and not is_blackout;
    if d.id is null or d.plays_on is distinct from mv.was then
      raise exception 'The schedule changed since this was opened. Reload the page.' using errcode = '55000';
    end if;
    if mv.day is null or mv.day = mv.was then raise exception 'Pick another date' using errcode = '22023'; end if;
    -- A skipped date or an empty night gives way; one with games doesn't
    if exists (select 1 from event_days o join matches m on m.day_id = o.id where o.event_id = p_event and o.plays_on = mv.day) then
      raise exception 'There are already games on %', to_char(mv.day, 'FMMon FMDD') using errcode = '22023';
    end if;
    delete from event_days where event_id = p_event and plays_on = mv.day;

    was_dow := extract(dow from mv.was);
    dow := extract(dow from mv.day);
    if exists (select 1 from matches where day_id = d.id and not private.can_move(id)) then
      -- Some of it was played: that part stays, and the rest gets a night of its own with the same refs
      insert into event_days (event_id, plays_on, label, is_playoffs, note, moved)
        values (p_event, mv.day, d.label, d.is_playoffs, d.note, true) returning id into new_day;
      insert into ref_assignments (event_id, official_id, day_id, court_id)
        select a.event_id, a.official_id, new_day, a.court_id from ref_assignments a where a.day_id = d.id
          and (a.official_id is null or exists (
            select 1 from league_officials o where o.league_id = lg.id and o.official_id = a.official_id and o.active));
    else
      update event_days set plays_on = mv.day, moved = true where id = d.id;
      new_day := d.id;
    end if;
    update matches set
      day_id = new_day,
      status = case when if_necessary then status else 'scheduled' end, -- a postponed game has its new date now
      starts_at = ((starts_at at time zone lg.timezone) + (mv.day - mv.was) * interval '1 day') at time zone lg.timezone,
      updated_at = now()
      where day_id = d.id and private.can_move(id);
    get diagnostics k = row_count;
    n := n + k;

    -- Another weekday can have its own times and venues (event_slots, event_courts): games take that day's matching time
    if dow <> was_dow and not d.is_playoffs then
      update matches m set slot_id = s.id from event_slots o, event_slots s
        where m.day_id = new_day and o.id = m.slot_id and s.event_id = p_event and s.starts_at = o.starts_at
          and s.weekday is not distinct from private.own_day(p_event, dow, false);
      if exists (
        select 1 from matches m join event_slots s on s.id = m.slot_id
        where m.day_id = new_day and s.weekday is distinct from private.own_day(p_event, dow, false)
      ) or (private.own_day(p_event, dow, true) is distinct from private.own_day(p_event, was_dow, true) and exists (
        select 1 from matches m where m.day_id = new_day and (
          (m.court_id is not null and not exists (select 1 from event_courts c where c.event_id = p_event and c.court_id = m.court_id
             and c.weekday is not distinct from private.own_day(p_event, dow, true)))
          or (m.venue_id is not null and not exists (select 1 from event_venues v where v.event_id = p_event and v.venue_id = m.venue_id
             and v.weekday is not distinct from private.own_day(p_event, dow, true))))
      )) then
        raise exception '%s have their own times and venues in this season, and this night''s aren''t among them. Add them on the Venues page, or pick another date.',
          to_char(mv.day, 'FMDay') using errcode = '22023';
      end if;
    end if;
  end loop;

  -- The dates left with nothing on them stay listed as skipped
  insert into event_days (event_id, plays_on, is_blackout, moved)
    select p_event, (x ->> 'from')::date, true, not p_skip from jsonb_array_elements(p_moves) x
    where not exists (select 1 from event_days where id = (x ->> 'id')::uuid and is_playoffs)
    on conflict (event_id, plays_on) do nothing;

  -- The season ends on its last regular night at the earliest
  update seasons s set ends_on = greatest(s.ends_on, (
      select max(plays_on) from event_days where event_id = p_event and not is_playoffs and not is_blackout))
    where s.id = ev.season_id and s.ends_on is not null;

  -- The playoff dates in the settings follow, so saving the playoffs later doesn't put them back
  if p_playoff_days <> 0 or exists (
    select 1 from jsonb_array_elements(p_moves) x join event_days e on e.id = (x ->> 'id')::uuid and e.is_playoffs
  ) then
    update events set playoffs = t.moved from (
      select jsonb_agg(case when jsonb_typeof(b #> '{schedule,dates}') = 'array' then
          jsonb_set(b, '{schedule}', (b -> 'schedule') || (
            select jsonb_build_object('dates', coalesce(jsonb_agg(n.day order by n.day), '[]'))
              || case when b #> '{schedule,startTimes}' is null then '{}'
                 else jsonb_build_object('startTimes', coalesce(jsonb_agg(n.starts order by n.day), '[]')) end
            from (
              select distinct on (day) day, starts from (
                select to_char(coalesce(
                    (select (x ->> 'to')::date from jsonb_array_elements(p_moves) x join event_days e on e.id = (x ->> 'id')::uuid and e.is_playoffs
                      where x ->> 'from' = old.day),
                    old.day::date + p_playoff_days), 'YYYY-MM-DD') as day,
                  coalesce(b #>> array['schedule', 'startTimes', (old.i - 1)::text], b #>> '{schedule,startTime}') as starts, old.i
                from jsonb_array_elements_text(b #> '{schedule,dates}') with ordinality old(day, i)) d
              order by day, i) n))
        else b end order by i) as moved
      from jsonb_array_elements(coalesce(ev.playoffs, lg.playoffs)) with ordinality a(b, i)) t
    where events.id = p_event and t.moved is not null;
  end if;

  update events set schedule_version = schedule_version + 1 where id = p_event;
  return n;
end;
$$;
