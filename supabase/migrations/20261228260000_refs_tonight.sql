-- Retest findings (Dec 26). A ref set after tonight's games started reaches the ones with no ref and no score: before, they were
-- kept at "no ref" like games long over. And players on an unarchived season's teams are active, as the Players page says.

/**
 * Before any ref rule or swap changes: every played game gets what it has now as a rule of its own, the same way refFor
 * (src/lib/games/scorecard.ts) picks it. "No ref" is kept only once a game has a score or its night is over.
 */
create or replace function private.keep_past_refs(p_event uuid) returns void
language sql security definer set search_path = public, private as $$
  insert into ref_assignments (event_id, match_id, official_id)
  select p_event, x.id, x.ref
  from (
    select m.id, m.result_status, coalesce(d.plays_on, (m.starts_at at time zone l.timezone)::date) as night,
      (now() at time zone l.timezone)::date as today, (
      select a.official_id from ref_assignments a
      where a.event_id = p_event and a.match_id is null
        and (a.day_id is null or a.day_id = m.day_id) and (a.court_id is null or a.court_id = m.court_id)
      order by (a.day_id is not null) desc, (a.court_id is not null) desc limit 1) as ref
    from matches m
    join events e on e.id = m.event_id
    join leagues l on l.id = e.league_id
    left join event_days d on d.id = m.day_id
    where m.event_id = p_event and private.played(m.id)
      and not exists (select 1 from ref_assignments a where a.event_id = p_event and a.match_id = m.id)
  ) x
  where x.ref is not null or x.result_status <> 'none' or x.night < x.today;
$$;

/** When an admin removed someone who's on old rosters: only their name stays, and nothing makes them active again but an admin. */
alter table players add column removed_at timestamptz;
update players p set removed_at = a.at
from activity_log a join leagues l on l.id = a.league_id
where a.action = 'player_removed' and a.detail ->> 'kept' = 'true' and not p.active and p.org_id = l.org_id
  and trim(p.first_name || ' ' || p.last_name) = a.detail ->> 'name'
  and not exists (select 1 from player_contacts c where c.player_id = p.id);

create or replace function public.set_season_archived(p_season uuid, p_archived boolean) returns void
language plpgsql security definer set search_path = public, private as $$
declare
  lg uuid;
begin
  select league_id into lg from seasons where id = p_season;
  if lg is null or not (private.is_league_admin(lg) or private.is_service_role()) then
    raise exception 'Only league admins can archive seasons' using errcode = '42501';
  end if;
  update seasons set archived_at = case when p_archived then now() else null end, keep_active = not p_archived where id = p_season;
  if not p_archived then
    update players p set active = true
    where not p.active and p.removed_at is null
      and exists (select 1 from team_players t where t.season_id = p_season and t.player_id = p.id);
  end if;
end;
$$;
