-- "Ref: name" on each game. The refs' tables are staff-only; visitors get a game id and a name, nothing else, with the
-- ref picked as refFor (src/lib/games/scorecard.ts) picks it and the last name shortened as public_roster does.
create function public.public_refs(p_season uuid)
returns table (match_id uuid, name text)
language sql stable security definer set search_path = public, private as $$
  select m.id, concat_ws(' ', nullif(btrim(p.first_name), ''),
    case
      when btrim(p.last_name) = '' then null
      when private.is_league_admin(l.id)
        or coalesce(case when o.multiple_leagues then l.public_last_names end, o.public_last_names) then btrim(p.last_name)
      else upper(left(btrim(p.last_name), 1)) || '.'
    end)
  from seasons s
  join leagues l on l.id = s.league_id
  join organizations o on o.id = l.org_id
  join events e on e.season_id = s.id
  join matches m on m.event_id = e.id
  -- The most specific rule: the game, then night and court, night, court, season. A null ref there means nobody.
  cross join lateral (
    select a.official_id from ref_assignments a
    where a.event_id = e.id and (a.match_id = m.id or (a.match_id is null
      and (a.day_id is null or a.day_id = m.day_id) and (a.court_id is null or a.court_id = m.court_id)))
    order by (a.match_id is not null) desc, (a.day_id is not null) desc, (a.court_id is not null) desc
    limit 1
  ) r
  join officials f on f.id = r.official_id
  join players p on p.id = f.player_id
  where s.id = p_season and private.season_visible(s.id) and m.status not in ('cancelled', 'postponed')
  order by m.id; -- the reader pages through it
$$;
revoke all on function public.public_refs(uuid) from public;
grant execute on function public.public_refs(uuid) to anon, authenticated, service_role;
