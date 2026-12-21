-- Each game day can have its own times and places (Mike, Dec 22). weekday null = every day (the season's set);
-- 0 (Sunday) … 6 (Saturday) = only that day, replacing the season's set for it. A day with no rows of its own is the
-- same as the season. Playoff nights always use the season's set.
alter table event_slots add column weekday smallint check (weekday between 0 and 6);
alter table event_slots drop constraint event_slots_event_id_starts_at_key;
alter table event_slots add constraint event_slots_day_time unique nulls not distinct (event_id, weekday, starts_at);

alter table event_courts drop constraint event_courts_pkey;
alter table event_courts add column id uuid primary key default gen_random_uuid(),
  add column weekday smallint check (weekday between 0 and 6),
  add constraint event_courts_day_court unique nulls not distinct (event_id, weekday, court_id);

alter table event_venues drop constraint event_venues_pkey;
alter table event_venues add column id uuid primary key default gen_random_uuid(),
  add column weekday smallint check (weekday between 0 and 6),
  add constraint event_venues_day_venue unique nulls not distinct (event_id, weekday, venue_id);

-- A season's venues and courts, or one weekday's (empty lists there = back to the season's). Courts must belong to
-- the chosen venues; a court can't be taken away from games that are on it.
drop function public.set_event_venues(uuid, uuid[], uuid[]);
create function public.set_event_venues(p_event uuid, p_venues uuid[], p_courts uuid[], p_weekday smallint default null) returns void
language plpgsql set search_path = public, private as $$
declare
  lg uuid := private.event_league(p_event);
  allowed uuid[] := p_courts;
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

-- A season's time slots, or one weekday's (an empty list there = back to the season's). A slot with games can't be
-- removed; games move to the matching time when their day switches between its own list and the season's.
drop function public.save_event_slots(uuid, jsonb);
create function public.save_event_slots(p_event uuid, p_slots jsonb, p_weekday smallint default null) returns void
language plpgsql set search_path = public, private as $$
declare
  lg uuid := private.event_league(p_event);
  target smallint := p_weekday;
  allowed time[];
begin
  if lg is null or not private.is_league_admin(lg) then raise exception 'Only league admins can do that' using errcode = '42501'; end if;
  if jsonb_typeof(p_slots) <> 'array' then raise exception 'Bad time slots' using errcode = '22023'; end if;
  allowed := array(select (x ->> 'starts_at')::time from jsonb_array_elements(p_slots) x);
  if p_weekday is not null and cardinality(allowed) = 0 then
    target := null;
    allowed := array(select starts_at from event_slots where event_id = p_event and weekday is null);
  end if;
  if exists (
    select 1 from matches m join event_slots s on s.id = m.slot_id left join event_days d on d.id = m.day_id
    where m.event_id = p_event and s.starts_at <> all (allowed)
      and case when p_weekday is null then s.weekday is null
          else m.bracket_id is null and extract(dow from d.plays_on) = p_weekday end
  ) then
    raise exception 'Games are already scheduled in a time slot you removed.' using errcode = '22023';
  end if;
  insert into event_slots (event_id, weekday, starts_at, label, sort_order)
    select p_event, p_weekday, (x.v ->> 'starts_at')::time, nullif(trim(x.v ->> 'label'), ''), x.o
    from jsonb_array_elements(p_slots) with ordinality x(v, o)
    on conflict (event_id, weekday, starts_at) do update set label = excluded.label, sort_order = excluded.sort_order;
  if p_weekday is not null then
    update matches m set slot_id = n.id
    from event_days d, event_slots o, event_slots n
    where m.event_id = p_event and m.bracket_id is null and d.id = m.day_id and extract(dow from d.plays_on) = p_weekday
      and o.id = m.slot_id and n.event_id = p_event and n.weekday is not distinct from target
      and n.starts_at = o.starts_at and n.id <> o.id;
  end if;
  delete from event_slots where event_id = p_event and weekday is not distinct from p_weekday
    and starts_at not in (select (x ->> 'starts_at')::time from jsonb_array_elements(p_slots) x);
end;
$$;

revoke all on function public.set_event_venues(uuid, uuid[], uuid[], smallint) from public, anon;
revoke all on function public.save_event_slots(uuid, jsonb, smallint) from public, anon;
grant execute on function public.set_event_venues(uuid, uuid[], uuid[], smallint) to authenticated, service_role;
grant execute on function public.save_event_slots(uuid, jsonb, smallint) to authenticated, service_role;
