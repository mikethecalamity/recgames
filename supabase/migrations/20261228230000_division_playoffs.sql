-- Playoffs with divisions: each seed can name its division, so one bracket can take teams from several.
-- p_standings: { "all": [team ids], "divisions": [[team ids], ...] }, best first.
create or replace function public.fill_playoff_seeds(p_event uuid, p_standings jsonb, p_bracket uuid default null) returns int
language plpgsql security definer set search_path = public, private as $$
declare
  ev events;
  n int;
begin
  select * into ev from events where id = p_event for update;
  if ev.id is null then raise exception 'No such event' using errcode = 'P0002'; end if;
  if not (is_league_admin(ev.league_id) or is_service_role()) then
    raise exception 'Only league admins can fill playoff seeds' using errcode = '42501';
  end if;
  if jsonb_typeof(p_standings -> 'all') is distinct from 'array' or jsonb_typeof(coalesce(p_standings -> 'divisions', '[]')) <> 'array' then
    raise exception 'Bad standings' using errcode = '22023';
  end if;
  -- Wait for any score being saved right now, so the checks below see it
  perform 1 from matches where event_id = p_event and bracket_id is not null order by id for update;
  if p_bracket is not null then
    perform private.open_bracket(p_event, p_bracket);
  elsif exists (select 1 from brackets where event_id = p_event) and not exists (
    select 1 from brackets b where b.event_id = p_event
      and not exists (select 1 from matches s where s.bracket_id = b.id and s.result_status <> 'none')
  ) then
    raise exception 'Every bracket already has scores, so the seeds can''t change.' using errcode = '55000';
  end if;
  if exists (
    select 1 from (select x as id from jsonb_array_elements_text(p_standings -> 'all') x
                   union all select y from jsonb_array_elements(coalesce(p_standings -> 'divisions', '[]')) e, jsonb_array_elements_text(e) y) t
    where not exists (select 1 from teams k where k.id = t.id::uuid and k.season_id = ev.season_id)
  ) then
    raise exception 'The standings name a team that isn''t in this season' using errcode = '22023';
  end if;

  -- A side's team is the seed-th team of its list: its division's (by position, from 0), or everyone's when it names none
  -- (null when the list is shorter or the side isn't a seed)
  update matches t set
    home_team_id = coalesce(pick.home, t.home_team_id),
    away_team_id = coalesce(pick.away, t.away_team_id),
    updated_at = now()
  from (
    select m.id,
      case when m.home_source ->> 'kind' = 'seed' then (l.home ->> ((m.home_source ->> 'seed')::int - 1))::uuid end as home,
      case when m.away_source ->> 'kind' = 'seed' then (l.away ->> ((m.away_source ->> 'seed')::int - 1))::uuid end as away
    from matches m
    cross join lateral (select
      case when m.home_source ? 'division' then p_standings -> 'divisions' -> (m.home_source ->> 'division')::int else p_standings -> 'all' end as home,
      case when m.away_source ? 'division' then p_standings -> 'divisions' -> (m.away_source ->> 'division')::int else p_standings -> 'all' end as away) l
    where m.event_id = p_event and m.bracket_id is not null and (p_bracket is null or m.bracket_id = p_bracket)
      and not exists (select 1 from matches s where s.bracket_id = m.bracket_id and s.result_status <> 'none')
  ) pick
  where t.id = pick.id and (pick.home is not null or pick.away is not null);
  get diagnostics n = row_count;
  update events set status = 'playoffs' where id = p_event and status in ('setup', 'scheduled', 'playing');
  return n;
end;
$$;

-- With a set of brackets each ("North · Finals", key "finals-d1"), a division's new name goes on its brackets
create function private.division_renamed() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  update brackets b set name = new.name || substr(b.name, strpos(b.name, ' · '))
    from events e
    where e.id = b.event_id and e.season_id = new.season_id and b.key ~ ('-d' || new.sort_order || '$') and strpos(b.name, ' · ') > 0
      and left(b.name, length(new.name) + 3) <> new.name || ' · ';
  return new;
end;
$$;
revoke all on function private.division_renamed() from public, anon, authenticated;
-- save_divisions first sets every name aside as its id, so two can trade
create trigger division_renamed after update of name on divisions
  for each row when (new.name <> new.id::text) execute function private.division_renamed();

-- Seeds name a division by its position, so once a playoff game has a score none can go
create function private.keep_played_divisions() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  if exists (select 1 from seasons where id = old.season_id) and exists (
    select 1 from matches m join events e on e.id = m.event_id
    where e.season_id = old.season_id and m.bracket_id is not null and m.result_status <> 'none'
  ) then
    raise exception 'The playoffs have scores, so a division can''t be deleted.' using errcode = '55000';
  end if;
  return old;
end;
$$;
revoke all on function private.keep_played_divisions() from public, anon, authenticated;
create trigger keep_played_divisions before delete on divisions for each row execute function private.keep_played_divisions();

-- As before, and a playoffs setup of the season's own comes along
create or replace function public.import_season(p_league uuid, p_season jsonb) returns uuid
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
  -- The divisions shared one playoff in the file: that's the season's own setup, not the league's
  if jsonb_typeof(p_season -> 'own_playoffs') = 'array' then
    update events set playoffs = p_season -> 'own_playoffs' where season_id = sid;
  end if;
  return sid;
end;
$$;
