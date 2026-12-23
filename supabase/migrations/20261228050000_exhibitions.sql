-- An exhibition: played and scored like any regular-season match, but it doesn't count in the standings.
alter table matches add column exhibition boolean not null default false,
  add constraint matches_exhibition_check check (not exhibition or bracket_id is null);
grant update (exhibition) on matches to authenticated;

-- Season import, as before, then marks the exhibitions ("exhibition": true on a game).
alter function public.import_season(uuid, jsonb) rename to import_season_places;
alter function public.import_season_places(uuid, jsonb) set schema private;
revoke all on function private.import_season_places(uuid, jsonb) from public, anon, authenticated, service_role;
create function public.import_season(p_league uuid, p_season jsonb) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare
  sid uuid := private.import_season_places(p_league, p_season); -- checks who is asking
  marked int;
begin
  update matches m set exhibition = true
  from jsonb_array_elements(p_season -> 'games') g, events e, leagues l
  left join pg_timezone_names z on z.name = l.timezone
  where (g ->> 'exhibition')::boolean and e.season_id = sid and l.id = p_league
    and m.event_id = e.id and m.bracket_id is null
    and m.starts_at = ((g ->> 'date')::date + (g ->> 'time')::time) at time zone coalesce(z.name, 'UTC')
    and m.home_team_id = (select t.id from teams t where t.season_id = sid and lower(t.name) = lower(g ->> 'home'));
  get diagnostics marked = row_count;
  if marked <> (select count(*) from jsonb_array_elements(p_season -> 'games') g where (g ->> 'exhibition')::boolean) then
    raise exception 'An exhibition in the file couldn''t be marked, so nothing was imported' using errcode = '22023';
  end if;
  return sid;
end;
$$;
revoke all on function public.import_season(uuid, jsonb) from public, anon;
grant execute on function public.import_season(uuid, jsonb) to authenticated, service_role;
