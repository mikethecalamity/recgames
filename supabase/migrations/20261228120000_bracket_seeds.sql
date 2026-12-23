-- Playoff seeds one bracket at a time (Mike, Dec 23): fill one, or clear it back to its placeholders. A score locks its bracket.
-- p_bracket null fills every bracket without scores, as before.
drop function public.fill_playoff_seeds(uuid, jsonb);
create function public.fill_playoff_seeds(p_event uuid, p_standings jsonb, p_bracket uuid default null) returns int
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
  if jsonb_typeof(p_standings -> 'all') is distinct from 'array' or jsonb_typeof(coalesce(p_standings -> 'byDivision', '{}')) <> 'object' then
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
                   union all select y from jsonb_each(coalesce(p_standings -> 'byDivision', '{}')) e, jsonb_array_elements_text(e.value) y) t
    where not exists (select 1 from teams k where k.id = t.id::uuid and k.season_id = ev.season_id)
  ) then
    raise exception 'The standings name a team that isn''t in this season' using errcode = '22023';
  end if;

  -- A side's team is the seed-th team of its list (null when the list is shorter or the side isn't a seed)
  update matches t set
    home_team_id = coalesce(pick.home, t.home_team_id),
    away_team_id = coalesce(pick.away, t.away_team_id),
    updated_at = now()
  from (
    select m.id,
      case when m.home_source ->> 'kind' = 'seed' then (l.list ->> ((m.home_source ->> 'seed')::int - 1))::uuid end as home,
      case when m.away_source ->> 'kind' = 'seed' then (l.list ->> ((m.away_source ->> 'seed')::int - 1))::uuid end as away
    from matches m
    cross join lateral (select case when m.division_id is null then p_standings -> 'all'
                                    else p_standings -> 'byDivision' -> (m.division_id::text) end as list) l
    where m.event_id = p_event and m.bracket_id is not null and (p_bracket is null or m.bracket_id = p_bracket)
      and not exists (select 1 from matches s where s.bracket_id = m.bracket_id and s.result_status <> 'none')
  ) pick
  where t.id = pick.id and (pick.home is not null or pick.away is not null);
  get diagnostics n = row_count;
  update events set status = 'playoffs' where id = p_event and status in ('setup', 'scheduled', 'playing');
  return n;
end;
$$;

-- The bracket is this season's and has no scores, else an error says why
create function private.open_bracket(p_event uuid, p_bracket uuid) returns void
language plpgsql stable security definer set search_path = public, private as $$
begin
  if not exists (select 1 from brackets where id = p_bracket and event_id = p_event) then
    raise exception 'That bracket isn''t in this season any more. Reload the page.' using errcode = '22023';
  end if;
  if exists (select 1 from matches where bracket_id = p_bracket and result_status <> 'none') then
    raise exception 'That bracket already has scores, so its seeds can''t change.' using errcode = '55000';
  end if;
end;
$$;

-- Takes the seeded teams out again. Teams picked by name, and those another bracket sent here, stay. Nothing of this
-- bracket's went on to another one: that takes a score.
create function public.clear_playoff_seeds(p_event uuid, p_bracket uuid) returns int
language plpgsql security definer set search_path = public, private as $$
declare
  ev events;
  n int;
begin
  select * into ev from events where id = p_event for update;
  if ev.id is null then raise exception 'No such event' using errcode = 'P0002'; end if;
  if not (is_league_admin(ev.league_id) or is_service_role()) then
    raise exception 'Only league admins can clear playoff seeds' using errcode = '42501';
  end if;
  -- Wait for any score being saved right now, so the check below sees it
  perform 1 from matches where event_id = p_event and bracket_id is not null order by id for update;
  perform private.open_bracket(p_event, p_bracket);
  update matches set
    home_team_id = case when home_source ->> 'kind' = 'seed' then null else home_team_id end,
    away_team_id = case when away_source ->> 'kind' = 'seed' then null else away_team_id end,
    updated_at = now()
  where bracket_id = p_bracket
    and ((home_source ->> 'kind' = 'seed' and home_team_id is not null) or (away_source ->> 'kind' = 'seed' and away_team_id is not null));
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function private.open_bracket(uuid, uuid) from public, anon, authenticated;
revoke all on function public.fill_playoff_seeds(uuid, jsonb, uuid), public.clear_playoff_seeds(uuid, uuid) from public, anon;
grant execute on function public.fill_playoff_seeds(uuid, jsonb, uuid), public.clear_playoff_seeds(uuid, uuid) to authenticated, service_role;
