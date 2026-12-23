-- Change a night (Mike, Dec 23): move it, move that weekday's nights back a week, move it to the end of the regular
-- season, or cancel it. src/lib/games/night-change.ts works out the dates; this applies them in one go.

-- On a skipped date: its games went to another date, so its week still counts toward the season's weeks. On a night:
-- it was moved, so saving the season's dates leaves it alone though it's off their pattern.
alter table event_days add column moved boolean not null default false;

/**
 * p_moves: [{"id": night, "from": its date now, "to": its new date}]. Games not played yet move, keeping their time where
 * the league plays; games with a result (or cancelled) stay on their date. p_skip: the emptied date is a skipped week
 * (its week no longer counts). p_playoff_days: how far the playoff dates in the settings move.
 * p_cancel: a night whose games are cancelled instead. Returns how many games changed.
 */
create function public.change_night(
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
      select jsonb_agg(case when jsonb_typeof(b #> '{schedule,dates}') = 'array' then jsonb_set(b, '{schedule,dates}', (
          select coalesce(jsonb_agg(distinct to_char(coalesce(
            (select (x ->> 'to')::date from jsonb_array_elements(p_moves) x join event_days e on e.id = (x ->> 'id')::uuid and e.is_playoffs
              where x ->> 'from' = old.day),
            old.day::date + p_playoff_days), 'YYYY-MM-DD')), '[]')
          from jsonb_array_elements_text(b #> '{schedule,dates}') old(day))) else b end order by i) as moved
      from jsonb_array_elements(coalesce(ev.playoffs, lg.playoffs)) with ordinality a(b, i)) t
    where events.id = p_event and t.moved is not null;
  end if;

  update events set schedule_version = schedule_version + 1 where id = p_event;
  return n;
end;
$$;

/** No score and not cancelled: a game that goes along when its night moves. */
create function private.can_move(p_match uuid) returns boolean
language sql stable security definer set search_path = public, private as $$
  select m.result_status = 'none' and (m.status in ('scheduled', 'postponed'))
    and not exists (select 1 from match_sets s where s.match_id = m.id)
  from matches m where m.id = p_match;
$$;

/** The weekday whose own times (or venues) this day uses, or null for the season's. */
create function private.own_day(p_event uuid, p_dow smallint, p_venues boolean) returns smallint
language sql stable security definer set search_path = public, private as $$
  select case when case when p_venues
    then exists (select 1 from event_venues where event_id = p_event and weekday = p_dow)
      or exists (select 1 from event_courts where event_id = p_event and weekday = p_dow)
    else exists (select 1 from event_slots where event_id = p_event and weekday = p_dow) end then p_dow end;
$$;
revoke all on function private.can_move(uuid), private.own_day(uuid, smallint, boolean) from public, anon, authenticated;
revoke all on function public.change_night(uuid, int, jsonb, boolean, int, uuid) from public, anon;
grant execute on function public.change_night(uuid, int, jsonb, boolean, int, uuid) to authenticated, service_role;

-- As before, but a night that was moved stays, whatever the dates' pattern says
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
    on conflict (event_id, plays_on) do update set is_blackout = excluded.is_blackout where not event_days.is_playoffs;
  update events set every_days = p_every where id = p_event;
  update seasons set starts_on = p_starts, ends_on = p_ends where id = (select season_id from events where id = p_event);
end;
$$;
