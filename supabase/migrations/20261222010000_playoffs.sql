-- Playoffs setup: the config lives on the league (the default, no team picks) and on the season (null = the league's).
-- Saving a season's playoffs builds its brackets and placeholder games in one call (save_season_playoffs, which uses
-- save_brackets); fill_playoff_seeds puts teams in the seed slots from the final standings.

alter table leagues add column playoffs jsonb not null default '[]' check (jsonb_typeof(playoffs) = 'array');
alter table events add column playoffs jsonb check (playoffs is null or jsonb_typeof(playoffs) = 'array');
grant update (playoffs) on leagues to authenticated;

-- save_brackets, extended: a game may carry its own format ("format", "sets"), division, court, and a date and time
-- ("plays_on" "2027-04-20", "time" "18:00", read in the league's time zone; the night must already exist). Ids must
-- belong to this season. It no longer moves the season to 'playoffs' (setting up brackets isn't starting them).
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
    coalesce((select d.id from event_days d where d.event_id = p_event and d.plays_on = (m ->> 'plays_on')::date), (m ->> 'day_id')::uuid),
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

create or replace function public.save_match_result(
  p_match uuid,
  p_sets jsonb,
  p_status match_status default 'final',
  p_forfeit_winner match_side default null,
  p_result_status result_status default 'confirmed',
  p_entered_by_team uuid default null,
  p_link uuid default null
) returns matches
language plpgsql security definer set search_path = public, private as $$
declare
  m matches;
  league uuid;
  admin boolean;
  n int;
  i int;
  s jsonb;
  hp int;
  ap int;
  hs int := 0;
  aws int := 0;
  htot int := 0;
  atot int := 0;
  need int;
  complete boolean;
  winner uuid;
  loser uuid;
  target matches;
  rst matches;
  changes jsonb;
begin
  select * into m from matches where id = p_match for update;
  if m.id is null then raise exception 'No such match' using errcode = 'P0002'; end if;
  select league_id into league from events where id = m.event_id;
  admin := is_league_admin(league);
  if not (admin or is_service_role()) then
    raise exception 'Only league admins can enter this score' using errcode = '42501';
  end if;
  if admin and not is_service_role() then
    p_result_status := 'confirmed';
    p_entered_by_team := null;
  end if;
  if m.home_team_id is null or m.away_team_id is null then
    raise exception 'Both teams have to be known before a score goes in' using errcode = '55000';
  end if;

  need := m.sets / 2 + 1;
  if p_status = 'forfeit' then
    if p_forfeit_winner is null then raise exception 'Say which team wins the forfeit' using errcode = '22023'; end if;
    hs := case when p_forfeit_winner = 'home' then (case when m.format = 'fixed' then m.sets else need end) else 0 end;
    aws := case when p_forfeit_winner = 'away' then (case when m.format = 'fixed' then m.sets else need end) else 0 end;
    complete := true;
    delete from match_sets where match_id = p_match;
  elsif p_status in ('cancelled', 'postponed') then
    complete := false;
    delete from match_sets where match_id = p_match;
  else
    n := coalesce(jsonb_array_length(p_sets), 0);
    if n > m.sets then raise exception 'This match has at most % sets', m.sets using errcode = '22023'; end if;
    delete from match_sets where match_id = p_match;
    for i in 1..n loop
      s := p_sets -> (i - 1);
      hp := (s ->> 'home')::int;
      ap := (s ->> 'away')::int;
      if hp is null or ap is null or hp < 0 or ap < 0 then
        raise exception 'Set % needs whole numbers, 0 or more', i using errcode = '22023';
      end if;
      if hp = ap and not (m.sets = 1 and m.format = 'fixed') then
        raise exception 'Set % can''t be a tie', i using errcode = '22023';
      end if;
      if m.format = 'best_of' and (hs >= need or aws >= need) then
        raise exception 'Set % was played after the match was already won', i using errcode = '22023';
      end if;
      insert into match_sets (match_id, set_number, home_points, away_points) values (p_match, i, hp, ap);
      htot := htot + hp;
      atot := atot + ap;
      if hp > ap then hs := hs + 1; elsif ap > hp then aws := aws + 1; end if;
    end loop;
    complete := case when m.format = 'best_of' then hs >= need or aws >= need else n = m.sets end;
  end if;

  winner := case when complete and hs > aws then m.home_team_id when complete and aws > hs then m.away_team_id end;
  loser := case when winner = m.home_team_id then m.away_team_id when winner = m.away_team_id then m.home_team_id end;

  -- Bracket matches need a winner to finish
  if m.bracket_id is not null and complete and winner is null then
    raise exception 'A playoff game needs a winner' using errcode = '22023';
  end if;

  -- Move teams on (or take them back when a result is cleared or changed), unless the next game has started
  foreach target in array array(select x from matches x where x.id in (m.winner_to, m.loser_to) for update) loop
    if target.result_status <> 'none' or exists (select 1 from match_sets where match_id = target.id) then
      if (target.id = m.winner_to and winner is distinct from m.winner_team_id)
        or (target.id = m.loser_to and loser is distinct from (case when m.winner_team_id = m.home_team_id then m.away_team_id
                                                                     when m.winner_team_id = m.away_team_id then m.home_team_id end)) then
        raise exception 'The next playoff game already has a score. Clear it before changing this one.' using errcode = '55000';
      end if;
    end if;
  end loop;
  -- One statement, so a final that feeds both sides of the reset final never has the same team on both
  update matches t set
    home_team_id = case when t.id = m.winner_to and m.winner_to_side = 'home' then winner
                        when t.id = m.loser_to and m.loser_to_side = 'home' then loser else t.home_team_id end,
    away_team_id = case when t.id = m.winner_to and m.winner_to_side = 'away' then winner
                        when t.id = m.loser_to and m.loser_to_side = 'away' then loser else t.away_team_id end,
    updated_at = now()
  where t.id in (m.winner_to, m.loser_to);
  -- A reset final is only played if the losers-side team (away) takes the first final
  update matches set status = case when winner is not null and winner = m.away_team_id then 'scheduled'::match_status else 'postponed' end
  where id = m.winner_to and if_necessary;
  -- Another bracket may take this bracket's winner and runner-up from the reset game (viaReset). When the reset isn't
  -- needed, the first final's result stands in for it; when it is needed (or this result is cleared) those seeds wait.
  select * into rst from matches where id = m.winner_to and if_necessary;
  if rst.id is not null and (rst.winner_to is not null or rst.loser_to is not null) then
    if exists (select 1 from matches x where x.id in (rst.winner_to, rst.loser_to) and x.result_status <> 'none')
       and winner is distinct from m.winner_team_id then
      raise exception 'The next playoff game already has a score. Clear it before changing this one.' using errcode = '55000';
    end if;
    update matches t set
      home_team_id = case when t.id = rst.winner_to and rst.winner_to_side = 'home' then settled_winner
                          when t.id = rst.loser_to and rst.loser_to_side = 'home' then settled_loser else t.home_team_id end,
      away_team_id = case when t.id = rst.winner_to and rst.winner_to_side = 'away' then settled_winner
                          when t.id = rst.loser_to and rst.loser_to_side = 'away' then settled_loser else t.away_team_id end,
      updated_at = now()
    from (select case when winner = m.home_team_id then winner end as settled_winner,
                 case when winner = m.home_team_id then loser end as settled_loser) s
    where t.id in (rst.winner_to, rst.loser_to);
  end if;

  changes := jsonb_build_object(
    'before', jsonb_build_object('status', m.status, 'home_sets', m.home_sets, 'away_sets', m.away_sets,
                                 'home_points', m.home_points, 'away_points', m.away_points, 'result_status', m.result_status),
    'after', jsonb_build_object('status', p_status, 'sets', p_sets, 'result_status', p_result_status)
  );

  update matches set
    status = case when p_status in ('cancelled', 'postponed', 'forfeit') then p_status when complete then 'final' else 'scheduled' end,
    result_status = case when p_status in ('cancelled', 'postponed') or (not complete and hs + aws = 0) then 'none'::result_status
                         else p_result_status end,
    entered_by_team_id = case when p_result_status = 'none' then null else p_entered_by_team end,
    winner_team_id = winner,
    home_sets = hs, away_sets = aws, home_points = htot, away_points = atot,
    updated_at = now()
  where id = p_match
  returning * into m;

  insert into activity_log (league_id, event_id, match_id, user_id, link_id, action, detail)
  values (league, m.event_id, p_match, (select auth.uid()), p_link, case when admin then 'result_admin' else 'result' end, changes);
  return m;
end;
$$;

-- A season's playoff structure in one transaction. p_config is the season's own config (null = the league's), p_brackets
-- and p_matches as save_brackets takes them. Nights for the playoff dates are created (or marked as playoff nights);
-- playoff nights nothing uses any more go away. Refused once any playoff game has a result.
create or replace function public.save_season_playoffs(p_event uuid, p_config jsonb, p_brackets jsonb, p_matches jsonb) returns int
language plpgsql security definer set search_path = public, private as $$
declare
  ev events;
  n int;
begin
  select * into ev from events where id = p_event for update;
  if ev.id is null then raise exception 'No such event' using errcode = 'P0002'; end if;
  if not (is_league_admin(ev.league_id) or is_service_role()) then
    raise exception 'Only league admins can set up playoffs' using errcode = '42501';
  end if;
  if p_config is not null and jsonb_typeof(p_config) <> 'array' then raise exception 'Bad playoffs' using errcode = '22023'; end if;
  if jsonb_typeof(p_brackets) <> 'array' or jsonb_typeof(p_matches) <> 'array' then raise exception 'Bad playoffs' using errcode = '22023'; end if;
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
  n := save_brackets(p_event, p_brackets, p_matches);
  delete from event_days d where d.event_id = p_event and d.is_playoffs and not d.is_blackout
    and not exists (select 1 from matches m where m.day_id = d.id);
  update events set playoffs = p_config where id = p_event;
  return n;
end;
$$;

-- "Fill playoff seeds": puts teams into the seed slots of the season's brackets. p_standings:
-- {"all": [team ids, best first], "byDivision": {"<division id>": [team ids, best first]}}. Seed n gets the nth team of the
-- bracket's division (or of "all"). Winners of other brackets arrive through the games' feed pointers as those finish.
-- Moves the season to 'playoffs'. Refused once any playoff game has a result.
create or replace function public.fill_playoff_seeds(p_event uuid, p_standings jsonb) returns int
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
  if exists (select 1 from matches where event_id = p_event and bracket_id is not null and result_status <> 'none') then
    raise exception 'Playoff games already have scores, so the seeds can''t change.' using errcode = '55000';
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
    where m.event_id = p_event and m.bracket_id is not null
  ) pick
  where t.id = pick.id and (pick.home is not null or pick.away is not null);
  get diagnostics n = row_count;
  update events set status = 'playoffs' where id = p_event and status in ('setup', 'scheduled', 'playing');
  return n;
end;
$$;

revoke all on function public.save_season_playoffs(uuid, jsonb, jsonb, jsonb) from public, anon;
revoke all on function public.fill_playoff_seeds(uuid, jsonb) from public, anon;
grant execute on function public.save_season_playoffs(uuid, jsonb, jsonb, jsonb) to authenticated, service_role;
grant execute on function public.fill_playoff_seeds(uuid, jsonb) to authenticated, service_role;
