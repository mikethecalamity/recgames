-- Seasons and team imports: multi-row changes in one transaction each.

-- One email per player per league (the functions and actions check it; this makes a race impossible)
alter table player_contacts add column league_id uuid references leagues on delete cascade;
update player_contacts c set league_id = p.league_id from players p where p.id = c.player_id;
alter table player_contacts alter column league_id set not null;
create unique index player_contacts_league_email on player_contacts (league_id, email) where email is not null;

-- Keep league_id in step with the player, whoever inserts
create function private.contact_league() returns trigger language plpgsql security definer set search_path = public, private as $$
begin
  new.league_id := (select league_id from players where id = new.player_id);
  return new;
end;
$$;
create trigger contact_league before insert or update of player_id on player_contacts
  for each row execute function private.contact_league();

-- create_season: a private season and its event together.
create function public.create_season(p_league uuid, p_name text, p_slug text, p_starts_on date, p_ends_on date) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare
  sid uuid;
begin
  if not (private.is_league_admin(p_league) or private.is_service_role()) then
    raise exception 'Only league admins can create seasons' using errcode = '42501';
  end if;
  if p_name is null or length(trim(p_name)) = 0 then raise exception 'Give the season a name' using errcode = '22023'; end if;
  if p_slug is null or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception 'The season address can only use lowercase letters, numbers and dashes' using errcode = '22023';
  end if;
  if p_starts_on is not null and p_ends_on is not null and p_ends_on < p_starts_on then
    raise exception 'The season can''t end before it starts' using errcode = '22023';
  end if;
  if exists (select 1 from seasons where league_id = p_league and slug = p_slug) then
    raise exception 'This league already has a season at that address' using errcode = '23505';
  end if;
  insert into seasons (league_id, slug, name, starts_on, ends_on) values (p_league, p_slug, trim(p_name), p_starts_on, p_ends_on)
    returning id into sid;
  insert into events (league_id, season_id, kind, name) values (p_league, sid, 'season', trim(p_name));
  return sid;
end;
$$;

-- import_teams: p_teams = [{name, division, players:[{player_id?, first_name, last_name, email, phone, captain}]}].
-- Returns how many players were put on teams.
create function public.import_teams(p_season uuid, p_teams jsonb) returns int
language plpgsql security definer set search_path = public, private as $$
declare
  lg uuid;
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
  select league_id into lg from seasons where id = p_season;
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
        if not exists (select 1 from players where id = pid and league_id = lg) then
          raise exception 'A player in the import isn''t in this league' using errcode = '23503';
        end if;
      else
        if coalesce(trim(p ->> 'first_name'), '') = '' then raise exception 'A player on % has no name', tname using errcode = '22023'; end if;
        if em is not null and exists (select 1 from player_contacts where league_id = lg and email = em) then
          raise exception 'The email % already belongs to a player in this league', em using errcode = '23505';
        end if;
        base := trim(both '-' from regexp_replace(lower(trim(coalesce(p ->> 'first_name', '') || ' ' || coalesce(p ->> 'last_name', ''))), '[^a-z0-9]+', '-', 'g'));
        if base = '' then base := 'player'; end if;
        s := base; n := 1;
        while exists (select 1 from players where league_id = lg and slug = s) loop n := n + 1; s := base || '-' || n; end loop;
        insert into players (league_id, slug, first_name, last_name)
          values (lg, s, trim(p ->> 'first_name'), trim(coalesce(p ->> 'last_name', ''))) returning id into pid;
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
  return total;
end;
$$;

revoke all on function public.create_season(uuid, text, text, date, date) from public, anon;
revoke all on function public.import_teams(uuid, jsonb) from public, anon;
grant execute on function public.create_season(uuid, text, text, date, date) to authenticated, service_role;
grant execute on function public.import_teams(uuid, jsonb) to authenticated, service_role;
