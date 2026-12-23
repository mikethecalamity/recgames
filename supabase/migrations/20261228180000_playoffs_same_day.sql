-- Playoffs can be on a date with regular games (Mike, Dec 23), after the last of them: a date can now be both a regular night
-- and a playoff night, each its own row. The functions below are as before but for that.
alter table event_days drop constraint event_days_event_id_plays_on_key, add constraint event_days_date_key unique (event_id, plays_on, is_playoffs);

-- A playoff game starts before the last regular-season game does. Exhibitions, and games that are off, don't count.
create function private.playoffs_too_early(p_event uuid, p_games uuid[] default null) returns boolean
language sql stable security definer set search_path = public, private as $$
  select exists (select 1 from matches m where m.event_id = p_event and m.bracket_id is not null and m.status <> 'cancelled'
    and (p_games is null or m.id = any (p_games)) and m.starts_at <= (
    select max(r.starts_at) from matches r where r.event_id = p_event and r.bracket_id is null and not r.exhibition
      and r.status not in ('cancelled', 'postponed')));
$$;
revoke all on function private.playoffs_too_early(uuid, uuid[]) from public, anon, authenticated, service_role;

create or replace function public.move_playoff_games(p_event uuid, p_moves jsonb) returns int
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
             where d.is_blackout and not d.moved
               and not exists (select 1 from event_days o where o.event_id = p_event and o.plays_on = d.plays_on and o.is_playoffs)) then
    raise exception 'That date is skipped. Pick another date.' using errcode = '22023';
  end if;

  select timezone into tz from leagues where id = ev.league_id;
  insert into event_days (event_id, plays_on, is_playoffs)
    select distinct p_event, (x ->> 'plays_on')::date, true from jsonb_array_elements(p_moves) x where x ->> 'plays_on' is not null
    on conflict (event_id, plays_on, is_playoffs) do nothing;
  update matches m set
    day_id = (select d.id from event_days d where d.event_id = p_event and d.is_playoffs and d.plays_on = (x ->> 'plays_on')::date),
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
  if private.playoffs_too_early(p_event, array(select (x ->> 'id')::uuid from jsonb_array_elements(p_moves) x)) then
    raise exception 'Playoff games have to start after the last regular-season game' using errcode = '22023';
  end if;
  delete from event_days d where d.event_id = p_event and d.is_playoffs and not d.is_blackout
    and not exists (select 1 from matches m where m.day_id = d.id);
  return n;
end;
$$;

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

  -- A date skipped for the regular season isn't one for the playoffs, unless they're on it already
  if exists (select 1 from jsonb_array_elements(p_matches) m join event_days d on d.event_id = p_event and d.plays_on = (m ->> 'plays_on')::date
             where d.is_blackout and not d.moved
               and not exists (select 1 from event_days o where o.event_id = p_event and o.plays_on = d.plays_on and o.is_playoffs)) then
    raise exception 'A playoff date is a skipped one. Pick another date, or change that week first.' using errcode = '22023';
  end if;
  insert into event_days (event_id, plays_on, is_playoffs)
    select distinct p_event, (m ->> 'plays_on')::date, true from jsonb_array_elements(p_matches) m where m ->> 'plays_on' is not null
    on conflict (event_id, plays_on, is_playoffs) do nothing;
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
  if private.playoffs_too_early(p_event) then
    raise exception 'Playoff games have to start after the last regular-season game' using errcode = '22023';
  end if;
  delete from event_days d where d.event_id = p_event and d.is_playoffs and not d.is_blackout
    and not exists (select 1 from matches m where m.day_id = d.id);
  update events set playoffs = p_config where id = p_event;
  return n;
end;
$$;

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

  if (select count(*) <> count(distinct (x ->> 'to', e.is_playoffs)) or count(*) <> count(distinct x ->> 'id')
      from jsonb_array_elements(p_moves) x left join event_days e on e.id = (x ->> 'id')::uuid) then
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
    -- A skipped date or an empty night gives way; one with games of the same kind (regular or playoffs) doesn't
    if exists (select 1 from event_days o join matches m on m.day_id = o.id where o.event_id = p_event and o.plays_on = mv.day and o.is_playoffs = d.is_playoffs) then
      raise exception 'There are already games on %', to_char(mv.day, 'FMMon FMDD') using errcode = '22023';
    end if;
    delete from event_days o where o.event_id = p_event and o.plays_on = mv.day and (o.is_blackout or o.is_playoffs = d.is_playoffs)
      and not exists (select 1 from matches m where m.day_id = o.id);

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
    on conflict (event_id, plays_on, is_playoffs) do nothing;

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

create or replace function public.save_event_nights(p_event uuid, p_starts date, p_ends date, p_every int, p_nights jsonb) returns void
language plpgsql set search_path = public, private as $$
declare
  lg uuid := private.event_league(p_event);
begin
  if lg is null or not private.is_league_admin(lg) then raise exception 'Only league admins can do that' using errcode = '42501'; end if;
  if p_every is null or p_every < 1 or p_every > 60 then raise exception 'Pick how often it plays' using errcode = '22023'; end if;
  if p_starts is not null and p_ends is not null and p_ends < p_starts then
    raise exception 'The season can''t end before it starts' using errcode = '22023';
  end if;
  if jsonb_typeof(p_nights) <> 'array' then raise exception 'Bad nights' using errcode = '22023'; end if;
  if exists (
    select 1 from event_days d
    where d.event_id = p_event and not d.is_playoffs
      and exists (select 1 from matches m where m.day_id = d.id)
      and not exists (select 1 from jsonb_array_elements(p_nights) x
                      where (x ->> 'plays_on')::date = d.plays_on and not coalesce((x ->> 'blackout')::boolean, false))
      and not (d.moved and not exists (select 1 from jsonb_array_elements(p_nights) x where (x ->> 'plays_on')::date = d.plays_on))
  ) then
    raise exception 'Games are already scheduled on a night these dates would drop. Clear that night first.' using errcode = '22023';
  end if;
  delete from event_days d where d.event_id = p_event and not d.is_playoffs
    and not exists (select 1 from jsonb_array_elements(p_nights) x where (x ->> 'plays_on')::date = d.plays_on)
    and not (d.moved and exists (select 1 from matches m where m.day_id = d.id));
  insert into event_days (event_id, plays_on, is_blackout)
    select p_event, (x ->> 'plays_on')::date, coalesce((x ->> 'blackout')::boolean, false) from jsonb_array_elements(p_nights) x
    on conflict (event_id, plays_on, is_playoffs) do update set is_blackout = excluded.is_blackout;
  update events set every_days = p_every where id = p_event;
  update seasons set starts_on = p_starts, ends_on = p_ends where id = (select season_id from events where id = p_event);
end;
$$;

create or replace function public.save_brackets(p_event uuid, p_brackets jsonb, p_matches jsonb) returns int
language plpgsql security definer set search_path = public, private as $$
declare
  ev events;
  n int;
  tz text;
begin
  select * into ev from events where id = p_event for update;
  if ev.id is null then raise exception 'No such event' using errcode = 'P0002'; end if;
  if not (is_league_admin(ev.league_id) or is_service_role()) then
    raise exception 'Only league admins can set up playoffs' using errcode = '42501';
  end if;
  if exists (select 1 from matches where event_id = p_event and bracket_id is not null and result_status <> 'none') then
    raise exception 'Playoff games already have scores. Clear them before rebuilding the brackets.' using errcode = '55000';
  end if;

  -- Ids from the browser must belong to this season
  if exists (select 1 from jsonb_array_elements(p_matches) m, unnest(array[m ->> 'home_team_id', m ->> 'away_team_id']) t(id)
             where t.id is not null and not exists (select 1 from teams x where x.id = t.id::uuid and x.season_id = ev.season_id))
     or exists (select 1 from (select b ->> 'division_id' as id from jsonb_array_elements(p_brackets) b
                               union all select m ->> 'division_id' from jsonb_array_elements(p_matches) m) d
                where d.id is not null and not exists (select 1 from divisions x where x.id = d.id::uuid and x.season_id = ev.season_id))
     or exists (select 1 from jsonb_array_elements(p_matches) m
                where m ->> 'court_id' is not null
                  and not exists (select 1 from event_courts c where c.event_id = p_event and c.court_id = (m ->> 'court_id')::uuid))
     or exists (select 1 from jsonb_array_elements(p_matches) m
                where (m ->> 'day_id' is not null
                       and not exists (select 1 from event_days d where d.event_id = p_event and d.id = (m ->> 'day_id')::uuid))
                   or (m ->> 'slot_id' is not null
                       and not exists (select 1 from event_slots s where s.event_id = p_event and s.id = (m ->> 'slot_id')::uuid))) then
    raise exception 'A playoff game names a team, division, court, night or time slot that isn''t in this season' using errcode = '22023';
  end if;
  select timezone into tz from leagues where id = ev.league_id;

  delete from brackets where event_id = p_event; -- their matches go with them

  insert into brackets (event_id, division_id, key, name, kind, best_of, third_place, grand_final_reset, entrants, sort_order)
  select p_event, (b ->> 'division_id')::uuid, b ->> 'key', b ->> 'name', (b ->> 'kind')::bracket_kind, (b ->> 'best_of')::int,
    coalesce((b ->> 'third_place')::boolean, false), coalesce((b ->> 'grand_final_reset')::boolean, false),
    coalesce(b -> 'entrants', '[]'), coalesce((b ->> 'sort_order')::int, i::int)
  from jsonb_array_elements(p_brackets) with ordinality as x(b, i);

  insert into matches (event_id, bracket_id, bracket_key, part, bracket_round, position, home_source, away_source,
    home_team_id, away_team_id, if_necessary, format, sets, status, division_id, day_id, court_id, slot_id, starts_at)
  select p_event, br.id, m ->> 'key', (m ->> 'part')::bracket_part, (m ->> 'round')::int, (m ->> 'position')::int,
    m -> 'home_source', m -> 'away_source', (m ->> 'home_team_id')::uuid, (m ->> 'away_team_id')::uuid,
    coalesce((m ->> 'if_necessary')::boolean, false), coalesce((m ->> 'format')::set_format, 'best_of'),
    coalesce((m ->> 'sets')::int, br.best_of),
    case when coalesce((m ->> 'if_necessary')::boolean, false) then 'postponed'::match_status else 'scheduled' end,
    coalesce((m ->> 'division_id')::uuid, br.division_id),
    coalesce((select d.id from event_days d where d.event_id = p_event and d.is_playoffs and d.plays_on = (m ->> 'plays_on')::date), (m ->> 'day_id')::uuid),
    (m ->> 'court_id')::uuid, (m ->> 'slot_id')::uuid,
    coalesce(((m ->> 'plays_on') || ' ' || (m ->> 'time'))::timestamp at time zone tz, (m ->> 'starts_at')::timestamptz)
  from jsonb_array_elements(p_matches) m
  join brackets br on br.event_id = p_event and br.key = m ->> 'bracket';
  get diagnostics n = row_count;
  if n <> jsonb_array_length(p_matches) then
    raise exception 'A playoff game names a bracket that isn''t in this setup' using errcode = '23503';
  end if;

  update matches t set
    winner_to = (select w.id from matches w where w.event_id = p_event and w.bracket_key = m ->> 'winner_to'),
    winner_to_side = (m ->> 'winner_to_side')::match_side,
    loser_to = (select l.id from matches l where l.event_id = p_event and l.bracket_key = m ->> 'loser_to'),
    loser_to_side = (m ->> 'loser_to_side')::match_side
  from jsonb_array_elements(p_matches) m
  where t.event_id = p_event and t.bracket_key = m ->> 'key';

  insert into activity_log (league_id, event_id, user_id, action, detail)
  values (ev.league_id, p_event, (select auth.uid()), 'brackets_saved', jsonb_build_object('games', n));
  return n;
end;
$$;

create or replace function private.import_season(p_league uuid, p_season jsonb) returns uuid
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
    if not exists (select 1 from event_days where event_id = eid and plays_on = d and not is_blackout and not is_playoffs) then
      raise exception 'A game isn''t on one of the season''s nights' using errcode = '22023';
    end if;
    schedule := schedule || jsonb_build_array(jsonb_build_object(
      'day_id', (select id from event_days where event_id = eid and plays_on = d and not is_playoffs),
      'round', (select count(distinct date_trunc('week', plays_on + 1)) from event_days
                where event_id = eid and not is_blackout and not is_playoffs and date_trunc('week', plays_on + 1) <= date_trunc('week', d + 1)),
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
          on conflict (event_id, plays_on, is_playoffs) do nothing;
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
