-- Privacy settings: what anon and signed-in strangers can read of players, public_roster's names under every
-- organization / league combination, and who may change the settings. Rolled back at the end.
begin;

create function pg_temp.act(p_role text, p_sub uuid default null) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('role', p_role, 'sub', p_sub)::text, true);
  execute format('set local role %I', p_role);
end;
$$;
create function pg_temp.check(p_ok boolean, p_what text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_what; end if;
end;
$$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@example.com'),
  ('00000000-0000-0000-0000-0000000000a2', 'stranger@example.com'),
  ('00000000-0000-0000-0000-0000000000a3', 'leagueadmin@example.com'),
  ('00000000-0000-0000-0000-0000000000a4', 'otherorg@example.com');

select pg_temp.act('service_role');
select create_organization('Gull Rec', 'gull', '00000000-0000-0000-0000-0000000000a1', 'x');
select create_organization('Elm Club', 'elm', '00000000-0000-0000-0000-0000000000a4', 'x');
select create_season((select id from leagues where slug = 'gull'), 'Fall', 'fall', '2026-09-01', null);
reset role;
insert into league_admins (league_id, user_id, role) select id, '00000000-0000-0000-0000-0000000000a3', 'admin' from leagues where slug = 'gull';
update seasons set is_private = false;
create temp table ids as select s.id as season, l.org_id as org from seasons s join leagues l on l.id = s.league_id;
grant select on ids to anon, authenticated;
insert into teams (id, season_id, name) select '40000000-0000-0000-0000-0000000000b1', season, 'Kites' from ids;
insert into players (id, org_id, slug, first_name, last_name)
  select '50000000-0000-0000-0000-0000000000c1'::uuid, org, 'robin-sandoval', 'Robin', 'sandoval' from ids
  union all select '50000000-0000-0000-0000-0000000000c2'::uuid, org, 'mononym', 'Sky', '' from ids;
insert into player_contacts (player_id, phone, email) values ('50000000-0000-0000-0000-0000000000c1', '5550100100', 'robin@example.com');
insert into team_players (team_id, season_id, player_id, is_captain)
  select '40000000-0000-0000-0000-0000000000b1', season, id, last_name <> '' from ids, players;

create function pg_temp.last() returns text language sql as $$
  select last_name from public_roster((select season from ids)) where first_name = 'Robin';
$$;

-- Defaults: both, their team only, initials
select pg_temp.check((select (captains_see_contact, captains_see_all_contacts, public_last_names) = ('both', false, false)
  from organizations where slug = 'gull'), 'organization defaults');
select pg_temp.check((select num_nulls(captains_see_contact, captains_see_all_contacts, public_last_names) = 3
  from leagues where slug = 'gull'), 'a league follows the organization by default');

-- Every organization x league x multiple-leagues combination, for anon and a stranger
do $$
declare
  org boolean; lg boolean; multi boolean; expected text; who uuid;
begin
  foreach org in array array[true, false] loop
    foreach lg in array array[true, false, null]::boolean[] loop
      foreach multi in array array[true, false] loop
        update organizations set multiple_leagues = multi where slug = 'gull';
        update organizations set public_last_names = org where slug = 'gull';
        update leagues set public_last_names = lg where slug = 'gull';
        expected := case when coalesce(case when multi then lg end, org) then 'sandoval' else 'S.' end;
        perform pg_temp.act('anon');
        perform pg_temp.check(pg_temp.last() = expected, format('anon org %s league %s multi %s', org, lg, multi));
        perform pg_temp.check((select count(*) from players) = 0, 'anon reads no player rows');
        perform pg_temp.check((select count(*) from player_contacts) = 0, 'anon reads no contacts');
        foreach who in array array['00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a4']::uuid[] loop
          perform pg_temp.act('authenticated', who);
          perform pg_temp.check(pg_temp.last() = expected, format('stranger org %s league %s multi %s', org, lg, multi));
          perform pg_temp.check((select count(*) from players where org_id = (select i.org from ids i)) = 0, 'a stranger reads no player rows');
          perform pg_temp.check((select count(*) from player_contacts) = 0, 'a stranger reads no contacts');
        end loop;
        reset role;
      end loop;
    end loop;
  end loop;
end;
$$;

update organizations set public_last_names = false where slug = 'gull';
update leagues set public_last_names = null where slug = 'gull';
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a3');
select pg_temp.check(pg_temp.last() = 'sandoval', 'a league admin sees full names');
select pg_temp.check((select count(*) from players) = 2, 'a league admin reads the player rows');
reset role;
select pg_temp.act('anon');
select pg_temp.check((select last_name from public_roster((select season from ids)) where first_name = 'Sky') = '', 'no last name, no initial');
reset role;

-- A stranger changes nothing; a league admin changes the league but not the organization
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a2');
update organizations set public_last_names = true;
update leagues set public_last_names = true;
reset role;
select pg_temp.check((select not public_last_names from organizations where slug = 'gull'), 'a stranger can''t change the organization');
select pg_temp.check((select public_last_names is null from leagues where slug = 'gull'), 'a stranger can''t change the league');
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a3');
update organizations set public_last_names = true;
update leagues set captains_see_contact = 'email' where slug = 'gull';
reset role;
select pg_temp.check((select not public_last_names from organizations where slug = 'gull'), 'a league admin can''t change the organization');
select pg_temp.check((select captains_see_contact = 'email' from leagues where slug = 'gull'), 'a league admin changes the league');

-- Turning multiple leagues off keeps the league's choices on the organization; turning it on revives nothing
update organizations set multiple_leagues = true, public_last_names = true, captains_see_contact = 'both' where slug = 'gull';
update leagues set public_last_names = false, captains_see_contact = 'phone' where slug = 'gull';
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a1');
update organizations set multiple_leagues = false where slug = 'gull';
reset role;
select pg_temp.check((select (public_last_names, captains_see_contact, captains_see_all_contacts) = (false, 'phone', false)
  from organizations where slug = 'gull'), 'the organization takes the league''s choices and keeps the rest');
select pg_temp.act('anon');
select pg_temp.check(pg_temp.last() = 'S.', 'still initials after switching off');
reset role;
update organizations set multiple_leagues = true where slug = 'gull';
select pg_temp.check((select num_nulls(captains_see_contact, captains_see_all_contacts, public_last_names) = 3
  from leagues where slug = 'gull'), 'nothing revived');
select pg_temp.act('anon');
select pg_temp.check(pg_temp.last() = 'S.', 'still initials after switching back on');
reset role;

-- A private season gives the public nothing
update seasons set is_private = true;
select pg_temp.act('anon');
select pg_temp.check((select count(*) from public_roster((select season from ids))) = 0, 'a private season''s roster is hidden');
reset role;

rollback;
