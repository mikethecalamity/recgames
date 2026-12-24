-- Divisions in a season (Mike, Dec 24): off by default, and never on with fewer than two. A team's is teams.division_id.
alter table seasons
  add column divisions_on boolean not null default false,
  -- Whether games between two divisions count in the standings
  add column cross_division_counts boolean not null default true;
create unique index divisions_season_lower_name on divisions (season_id, lower(name));
-- Written by save_divisions and the imports only
revoke insert, update, delete on divisions from anon, authenticated;

create function private.enough_divisions() returns trigger
language plpgsql security definer set search_path = public, private as $$
declare
  sid uuid := case when tg_table_name = 'seasons' then (to_jsonb(new) ->> 'id')::uuid else (to_jsonb(old) ->> 'season_id')::uuid end;
begin
  if exists (select 1 from seasons where id = sid and divisions_on) and (select count(*) from divisions where season_id = sid) < 2 then
    raise exception 'Name at least two divisions' using errcode = '22023';
  end if;
  return null;
end;
$$;
revoke all on function private.enough_divisions() from public, anon, authenticated, service_role;
create trigger enough_divisions after insert or update of divisions_on on seasons for each row execute function private.enough_divisions();
create trigger enough_divisions after delete on divisions for each row execute function private.enough_divisions();

-- The season's divisions in order: [{ "id"?, "name" }]. The ones in p_deleted go, and their teams have no division; one in neither
-- was added since the page was opened, so nothing is saved.
-- Turning them off keeps the names and each team's. Returns them with their ids.
create function public.save_divisions(p_season uuid, p_on boolean, p_counts boolean, p_divisions jsonb, p_deleted uuid[] default '{}') returns jsonb
language plpgsql security definer set search_path = public, private as $$
declare
  lg uuid;
  archived timestamptz;
begin
  select league_id, archived_at into lg, archived from seasons where id = p_season for update;
  if lg is null or not (private.is_league_admin(lg) or private.is_service_role()) then
    raise exception 'Only league admins can change divisions' using errcode = '42501';
  end if;
  if archived is not null then raise exception 'Unarchive the season to change its divisions' using errcode = '55000'; end if;
  if p_on is null or p_counts is null or p_deleted is null or jsonb_typeof(p_divisions) is distinct from 'array' or jsonb_array_length(p_divisions) > 20 then
    raise exception 'A season can have up to 20 divisions' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_divisions) x where length(trim(coalesce(x ->> 'name', ''))) not between 1 and 100) then
    raise exception 'Name every division' using errcode = '22023';
  end if;
  if (select count(*) <> count(distinct lower(trim(x ->> 'name'))) or count(x ->> 'id') <> count(distinct x ->> 'id')
      from jsonb_array_elements(p_divisions) x) then
    raise exception 'Two divisions have the same name' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_divisions) x where x ->> 'id' is not null
      and not exists (select 1 from divisions d where d.id = (x ->> 'id')::uuid and d.season_id = p_season))
    or exists (select 1 from divisions d where d.season_id = p_season and d.id <> all (p_deleted)
      and not exists (select 1 from jsonb_array_elements(p_divisions) x where (x ->> 'id')::uuid = d.id)) then
    raise exception 'The divisions changed since this was opened. Reload the page.' using errcode = '55000';
  end if;
  update seasons set divisions_on = false where id = p_season and divisions_on;
  delete from divisions d where d.season_id = p_season and d.id = any (p_deleted);
  update divisions set name = id::text where season_id = p_season; -- aside, so two can trade names
  update divisions d set name = trim(x.v ->> 'name'), sort_order = x.n
    from jsonb_array_elements(p_divisions) with ordinality x(v, n) where d.id = (x.v ->> 'id')::uuid;
  insert into divisions (season_id, name, sort_order)
    select p_season, trim(x.v ->> 'name'), x.n from jsonb_array_elements(p_divisions) with ordinality x(v, n) where x.v ->> 'id' is null;
  update seasons set divisions_on = p_on, cross_division_counts = p_counts where id = p_season;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort_order), '[]') from divisions where season_id = p_season);
end;
$$;
revoke all on function public.save_divisions(uuid, boolean, boolean, jsonb, uuid[]) from public, anon;
grant execute on function public.save_divisions(uuid, boolean, boolean, jsonb, uuid[]) to authenticated, service_role;

-- As before, and the names of the divisions come along (a template's too), without teams
create or replace function public.create_season_from(
  p_league uuid, p_name text, p_slug text, p_starts_on date, p_ends_on date, p_from uuid, p_playoffs jsonb
) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare
  sid uuid := public.create_season(p_league, p_name, p_slug, p_starts_on, p_ends_on); -- checks who is asking
  src events%rowtype;
  theirs leagues%rowtype;
  eid uuid;
begin
  perform private.copy_season_settings(p_from, sid, p_playoffs);
  select * into src from events where season_id = p_from;
  select * into theirs from leagues where id = src.league_id and id <> p_league;
  update events set
    set_format = coalesce(src.set_format, theirs.set_format), sets_per_match = coalesce(src.sets_per_match, theirs.sets_per_match),
    weekdays = src.weekdays, regular_weeks = src.regular_weeks
  where season_id = sid returning id into eid;
  -- Its own venues in place of the league's
  delete from event_courts where event_id = eid;
  delete from event_venues where event_id = eid;
  insert into event_venues (event_id, weekday, venue_id, sort_order)
    select eid, weekday, venue_id, sort_order from event_venues where event_id = src.id;
  insert into event_courts (event_id, weekday, court_id, sort_order)
    select eid, weekday, court_id, sort_order from event_courts where event_id = src.id;
  insert into event_slots (event_id, weekday, starts_at, label, sort_order)
    select eid, weekday, starts_at, label, sort_order from event_slots where event_id = src.id;
  insert into divisions (season_id, name, sort_order) select sid, name, sort_order from divisions where season_id = p_from;
  update seasons n set divisions_on = o.divisions_on, cross_division_counts = o.cross_division_counts from seasons o where n.id = sid and o.id = p_from;
  return sid;
end;
$$;

-- As before, and a file with two or more divisions turns them on
create or replace function public.import_teams(p_season uuid, p_teams jsonb) returns int
language plpgsql security definer set search_path = public, private as $$
declare
  lg uuid;
  org uuid;
  t jsonb;
  p jsonb;
  tid uuid;
  did uuid;
  pid uuid;
  base text;
  s text;
  n int;
  total int := 0;
  tname text;
  pname text;
  em text;
begin
  select s2.league_id, l.org_id into lg, org from seasons s2 join leagues l on l.id = s2.league_id where s2.id = p_season;
  if lg is null then raise exception 'No such season' using errcode = 'P0002'; end if;
  if not (private.is_league_admin(lg) or private.is_service_role()) then
    raise exception 'Only league admins can import teams' using errcode = '42501';
  end if;
  if jsonb_typeof(p_teams) is distinct from 'array' then raise exception 'No teams to import' using errcode = '22023'; end if;

  for t in select * from jsonb_array_elements(p_teams) loop
    tname := trim(coalesce(t ->> 'name', ''));
    if tname = '' then raise exception 'A team has no name' using errcode = '22023'; end if;
    did := null;
    if coalesce(trim(t ->> 'division'), '') <> '' then
      select id into did from divisions where season_id = p_season and lower(name) = lower(trim(t ->> 'division'));
      if did is null then
        insert into divisions (season_id, name, sort_order)
          values (p_season, trim(t ->> 'division'), (select coalesce(max(sort_order), 0) + 1 from divisions where season_id = p_season))
          returning id into did;
      end if;
    end if;
    select id into tid from teams where season_id = p_season and lower(name) = lower(tname);
    if tid is null then
      insert into teams (season_id, division_id, name, sort_order)
        values (p_season, did, tname, (select coalesce(max(sort_order), 0) + 1 from teams where season_id = p_season))
        returning id into tid;
    elsif did is not null then
      update teams set division_id = did where id = tid;
    end if;

    for p in select * from jsonb_array_elements(coalesce(t -> 'players', '[]')) loop
      pid := nullif(p ->> 'player_id', '')::uuid;
      em := nullif(lower(trim(coalesce(p ->> 'email', ''))), '');
      if pid is not null then
        if not exists (select 1 from players where id = pid and org_id = org) then
          raise exception 'A player in the import isn''t in this organization' using errcode = '23503';
        end if;
      else
        if coalesce(trim(p ->> 'first_name'), '') = '' then raise exception 'A player on % has no name', tname using errcode = '22023'; end if;
        if em is not null and exists (select 1 from player_contacts where org_id = org and email = em) then
          raise exception 'The email % already belongs to a player in this organization', em using errcode = '23505';
        end if;
        base := trim(both '-' from regexp_replace(lower(trim(coalesce(p ->> 'first_name', '') || ' ' || coalesce(p ->> 'last_name', ''))), '[^a-z0-9]+', '-', 'g'));
        if base = '' then base := 'player'; end if;
        s := base; n := 1;
        while exists (select 1 from players where org_id = org and slug = s) loop n := n + 1; s := base || '-' || n; end loop;
        insert into players (org_id, slug, first_name, last_name)
          values (org, s, trim(p ->> 'first_name'), trim(coalesce(p ->> 'last_name', ''))) returning id into pid;
        if em is not null or nullif(p ->> 'phone', '') is not null then
          insert into player_contacts (player_id, phone, email) values (pid, nullif(p ->> 'phone', ''), em);
        end if;
      end if;
      if exists (select 1 from team_players where season_id = p_season and player_id = pid and team_id <> tid) then
        select first_name || ' ' || last_name into pname from players where id = pid;
        raise exception '% is already on another team this season', trim(pname) using errcode = '23505';
      end if;
      insert into team_players (team_id, season_id, player_id, is_captain)
        values (tid, p_season, pid, coalesce((p ->> 'captain')::boolean, false))
        on conflict (team_id, player_id) do update set is_captain = excluded.is_captain or team_players.is_captain;
      total := total + 1;
    end loop;
  end loop;
  -- Two or more in the file is a season with divisions
  if (select count(distinct lower(trim(x ->> 'division'))) >= 2 from jsonb_array_elements(p_teams) x where trim(coalesce(x ->> 'division', '')) <> '') then
    update seasons set divisions_on = true where id = p_season and not divisions_on;
  end if;
  if (select count(*) > 20 from divisions where season_id = p_season) then
    raise exception 'A season can have up to 20 divisions' using errcode = '22023';
  end if;
  return total;
end;
$$;
