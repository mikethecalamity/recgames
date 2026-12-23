-- A ref's link enters or changes the score of any game in its season (Mike, Dec 23): a sub may not want the link, so
-- another ref enters theirs. A score an admin saved stays the admin's. Captains' and players' links keep to their night.
create or replace function private.link_covers(p_link uuid, p_match uuid) returns boolean
language sql stable security definer set search_path = public, private as $$
  select exists (
    select 1 from access_links k
    join matches m on m.id = p_match and m.event_id = k.event_id
    join events e on e.id = m.event_id join leagues l on l.id = e.league_id
    left join event_days d on d.id = m.day_id
    where k.id = p_link
      -- A ref the league has deactivated is done
      and not exists (select 1 from league_officials x where x.league_id = l.id and x.official_id = k.official_id and not x.active)
      and case when k.kind = 'ref' then true
      when exists (select 1 from matches x where x.id = k.match_id) then k.match_id = m.id
      else k.plays_on = coalesce(d.plays_on, (m.starts_at at time zone l.timezone)::date) end
  );
$$;

-- As before, but a ref changes any confirmed score that an admin wasn't the last to save
create or replace function private.save_match_result_checked(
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
  l access_links;
  acting uuid;
begin
  if p_link is not null and private.is_service_role() then
    select * into m from matches where id = p_match for update;
    if m.id is null then raise exception 'No such match' using errcode = 'P0002'; end if;
    select * into l from access_links where id = p_link for share;
    if l.id is null or l.revoked_at is not null or l.expires_at <= now() or l.event_id <> m.event_id
      or exists (select 1 from events e join seasons s on s.id = e.season_id where e.id = m.event_id and s.archived_at is not null) then
      raise exception 'This link isn''t working' using errcode = '42501';
    end if;
    if p_status is null or p_status not in ('final', 'forfeit') or p_result_status is null or p_result_status = 'none'
      then
      raise exception 'Only an admin can do that' using errcode = '22023';
    end if;
    if m.status in ('cancelled', 'postponed') then
      raise exception 'This game is off. Ask an admin.' using errcode = '55000';
    end if;
    if exists (select 1 from score_disputes where match_id = p_match and status = 'open' and link_id is not null) then
      raise exception 'An admin is checking this score' using errcode = '55000';
    end if;

    if l.kind = 'ref' then
      if p_result_status <> 'confirmed' or p_entered_by_team is not null then
        raise exception 'Only an admin can do that' using errcode = '22023';
      end if;
      if m.result_status = 'confirmed' and not exists (
        select 1 from (select link_id from activity_log where match_id = p_match and action in ('result', 'result_admin')
                       order by id desc limit 1) last
        where last.link_id is not null
      ) then
        raise exception 'An admin entered this score. Ask an admin to change it.' using errcode = '55000';
      end if;
    else
      if p_entered_by_team is null or p_entered_by_team is distinct from m.home_team_id and p_entered_by_team is distinct from m.away_team_id then
        raise exception 'This link isn''t working' using errcode = '42501';
      end if;
      -- Entering acts for the entering team; confirming acts for the other one
      acting := case when p_result_status = 'entered' then p_entered_by_team
                     when p_entered_by_team = m.home_team_id then m.away_team_id else m.home_team_id end;
      if not exists (select 1 from team_players where team_id = acting and player_id = l.player_id) then
        raise exception 'This link isn''t working' using errcode = '42501';
      end if;
      if m.result_status = 'confirmed' then
        raise exception 'This score is confirmed. Ask an admin to change it.' using errcode = '55000';
      end if;
      if p_result_status = 'entered' then
        if p_status <> 'final' then raise exception 'Only an admin can do that' using errcode = '22023'; end if;
        if m.result_status = 'entered' and m.entered_by_team_id is distinct from p_entered_by_team then
          raise exception 'The other team just entered a score. Check it.' using errcode = '55000';
        end if;
      elsif m.result_status <> 'entered' or m.entered_by_team_id is distinct from p_entered_by_team or not (
        case when p_status = 'forfeit'
          then m.status = 'forfeit' and m.winner_team_id = case when p_forfeit_winner = 'home' then m.home_team_id else m.away_team_id end
          else m.status <> 'forfeit' and p_sets = (
            select coalesce(jsonb_agg(jsonb_build_object('home', home_points, 'away', away_points) order by set_number), '[]')
            from match_sets where match_id = p_match)
        end
      ) then
        raise exception 'The score changed. Look again before confirming.' using errcode = '55000';
      end if;
    end if;
  end if;
  return private.save_match_result(p_match, p_sets, p_status, p_forfeit_winner, p_result_status, p_entered_by_team, p_link);
end;
$$;
