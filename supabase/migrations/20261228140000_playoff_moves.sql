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
    raise exception 'A playoff date is already a regular-season night. Pick another date or skip that week first.' using errcode = '22023';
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
