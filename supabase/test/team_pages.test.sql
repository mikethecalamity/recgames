-- The public team page and calendar feed as an anonymous visitor: what they read is there for a public season, and
-- nothing is when the season, league or organization is private. Rolled back at the end.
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

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'owner@example.com');
select pg_temp.act('service_role');
select create_organization('Gull Rec', 'gull', '00000000-0000-0000-0000-0000000000a1', 'x');
select create_season((select id from leagues where slug = 'gull'), 'Fall', 'fall', '2026-09-01', null);
reset role;
update seasons set is_private = false;
create temp table ids as
  select s.id as season, l.org_id as org, e.id as event from seasons s join leagues l on l.id = s.league_id join events e on e.season_id = s.id;
grant select on ids to anon;
insert into teams (id, season_id, name) select '40000000-0000-0000-0000-0000000000b1', season, 'Kites' from ids;
insert into players (id, org_id, slug, first_name, last_name)
  select '50000000-0000-0000-0000-0000000000c1', org, 'robin-sandoval', 'Robin', 'Sandoval' from ids;
insert into team_players (team_id, season_id, player_id, is_captain)
  select '40000000-0000-0000-0000-0000000000b1', season, '50000000-0000-0000-0000-0000000000c1', true from ids;
insert into venues (id, org_id, name, address) select '60000000-0000-0000-0000-0000000000d1', org, 'Riverside Park', '1 Main St' from ids;
insert into courts (venue_id, name) values ('60000000-0000-0000-0000-0000000000d1', 'Court 1');
insert into matches (event_id, home_team_id) select event, '40000000-0000-0000-0000-0000000000b1' from ids;

-- Everything the page reads that belongs to the season
create function pg_temp.seen() returns int language sql as $$
  select (select count(*) from teams)::int + (select count(*) from seasons)::int + (select count(*) from events)::int
    + (select count(*) from matches)::int + (select count(*) from public_roster((select season from ids)))::int;
$$;

select pg_temp.act('anon');
select pg_temp.check(pg_temp.seen() = 5, 'anon reads the team, season, event, game and roster');
select pg_temp.check((select first_name = 'Robin' and last_name = 'S.' and is_captain from public_roster((select season from ids))),
  'the roster has the shortened name and the captain');
select pg_temp.check((select count(*) from players) = 0, 'anon reads no player rows');
select pg_temp.check((select address from venues) = '1 Main St' and (select name from courts) = 'Court 1', 'anon reads where the game is');
reset role;

update seasons set is_private = true;
select pg_temp.act('anon');
select pg_temp.check(pg_temp.seen() = 0, 'a private season has no team page');
reset role;
update seasons set is_private = false;

update leagues set is_private = true where slug = 'gull';
select pg_temp.act('anon');
select pg_temp.check(pg_temp.seen() = 0, 'nor does a private league');
reset role;
update leagues set is_private = false where slug = 'gull';

update organizations set is_private = true where slug = 'gull';
select pg_temp.act('anon');
select pg_temp.check(pg_temp.seen() = 0, 'nor does a private organization');
reset role;

rollback;
