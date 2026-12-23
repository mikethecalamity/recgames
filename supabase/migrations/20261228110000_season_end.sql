-- A season ends on its last night, playoffs included, however its nights change (Mike, Dec 23).
create function private.last_night(p_season uuid) returns date
language sql stable security definer set search_path = public, private as $$
  select max(d.plays_on) from event_days d join events e on e.id = d.event_id where e.season_id = p_season and not d.is_blackout;
$$;

create function private.season_end_follows() returns trigger
language plpgsql security definer set search_path = public, private as $$
declare
  sid uuid := (select season_id from events where id = coalesce(new.event_id, old.event_id));
  last date := private.last_night(sid);
begin
  update seasons set ends_on = last where id = sid and ends_on is distinct from last and ends_on is not null and last is not null;
  return null;
end;
$$;
create trigger season_end_follows after insert or delete or update of plays_on, is_blackout on event_days
  for each row execute function private.season_end_follows();

-- Saving the regular season's dates (or a page opened before the playoffs were dated) doesn't cut the playoffs off
create function private.season_end_covers() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  if new.ends_on is not null then new.ends_on := greatest(new.ends_on, private.last_night(new.id)); end if;
  return new;
end;
$$;
create trigger season_end_covers before update of ends_on on seasons for each row execute function private.season_end_covers();

revoke all on function private.last_night(uuid), private.season_end_follows(), private.season_end_covers() from public, anon, authenticated;

-- Seasons whose playoffs were dated before this
update seasons set ends_on = private.last_night(id) where ends_on < private.last_night(id);
