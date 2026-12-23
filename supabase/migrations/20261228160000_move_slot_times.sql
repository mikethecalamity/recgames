-- save_event_slots, as before, and a slot can say what time it was ("was"): it's the same slot at a new time, so its
-- games come along. One with a result keeps the time it was played at.
create or replace function public.save_event_slots(p_event uuid, p_slots jsonb, p_weekday smallint default null) returns void
language plpgsql security definer set search_path = public, private as $$
declare
  lg uuid := private.event_league(p_event);
  target smallint := p_weekday;
  allowed time[];
  taken time;
  renamed uuid[];
  times time[];
begin
  if lg is null or not private.is_league_admin(lg) then raise exception 'Only league admins can do that' using errcode = '42501'; end if;
  if jsonb_typeof(p_slots) is distinct from 'array' then raise exception 'Bad time slots' using errcode = '22023'; end if;

  -- A day's first times of its own start as the season's, so a changed one takes that day's games along
  if p_weekday is not null and jsonb_array_length(p_slots) > 0
    and not exists (select 1 from event_slots where event_id = p_event and weekday = p_weekday) then
    insert into event_slots (event_id, weekday, starts_at, label, sort_order)
      select p_event, p_weekday, starts_at, label, sort_order from event_slots where event_id = p_event and weekday is null;
    update matches m set slot_id = n.id from event_days d, event_slots o, event_slots n
      where m.event_id = p_event and m.bracket_id is null and d.id = m.day_id and extract(dow from d.plays_on) = p_weekday
        and o.id = m.slot_id and o.weekday is null and n.event_id = p_event and n.weekday = p_weekday and n.starts_at = o.starts_at;
  end if;
  select coalesce(array_agg(s.id), '{}'), coalesce(array_agg((x ->> 'starts_at')::time), '{}') into renamed, times
    from event_slots s join jsonb_array_elements(p_slots) x on s.starts_at = (x ->> 'was')::time and s.starts_at <> (x ->> 'starts_at')::time
    where s.event_id = p_event and s.weekday is not distinct from p_weekday;
  -- A removed slot can hand its time to one that moves there, once no game is in it
  select min(s.starts_at) into taken from event_slots s join matches m on m.slot_id = s.id
    where s.event_id = p_event and s.weekday is not distinct from p_weekday and s.starts_at = any (times) and s.id <> all (renamed);
  if taken is not null then
    raise exception 'Games are scheduled at %. Move them first.', to_char(date '2000-01-01' + taken, 'FMHH12:MI AM') using errcode = '22023';
  end if;
  delete from event_slots s
    where s.event_id = p_event and s.weekday is not distinct from p_weekday and s.starts_at = any (times) and s.id <> all (renamed);
  -- Aside first, so slots can also trade times
  update event_slots s set starts_at = r.n * interval '1 microsecond' + time '00:00' from unnest(renamed) with ordinality r(id, n) where s.id = r.id;
  update event_slots s set starts_at = r.at from unnest(renamed, times) r(id, at) where s.id = r.id;
  update matches m set updated_at = now(), starts_at = (coalesce((select plays_on from event_days d where d.id = m.day_id),
      (m.starts_at at time zone l.timezone)::date) + s.starts_at) at time zone l.timezone
  from event_slots s, leagues l
  where s.id = any (renamed) and m.slot_id = s.id and m.event_id = p_event and m.bracket_id is null and l.id = lg
    and m.status in ('scheduled', 'postponed', 'cancelled') and m.result_status = 'none' and not exists (select 1 from match_sets x where x.match_id = m.id);

  allowed := array(select (x ->> 'starts_at')::time from jsonb_array_elements(p_slots) x);
  if p_weekday is not null and cardinality(allowed) = 0 then
    target := null;
    allowed := array(select starts_at from event_slots where event_id = p_event and weekday is null);
  end if;
  select min(s.starts_at) into taken
    from matches m join event_slots s on s.id = m.slot_id left join event_days d on d.id = m.day_id
    where m.event_id = p_event and s.starts_at <> all (allowed)
      and case when p_weekday is null then s.weekday is null
          else m.bracket_id is null and extract(dow from d.plays_on) = p_weekday end;
  if taken is not null then
    raise exception 'Games are scheduled at %. Move them first.', to_char(date '2000-01-01' + taken, 'FMHH12:MI AM') using errcode = '22023';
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
