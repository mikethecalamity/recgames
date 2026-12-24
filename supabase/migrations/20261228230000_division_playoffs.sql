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
      and b.name not like new.name || ' · %';
  return new;
end;
$$;
-- save_divisions first sets every name aside as its id, so two can trade
create trigger division_renamed after update of name on divisions
  for each row when (new.name <> new.id::text) execute function private.division_renamed();
