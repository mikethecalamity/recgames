-- public_refs: the ref refFor would pick, a name only, nothing for private seasons, last names as set. Rolled back.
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

create temp table ids as select e.id as event, e.season_id as season, l.id as lg, l.org_id as org
  from events e join leagues l on l.id = e.league_id where l.slug = 'gull';
grant select on ids to anon, authenticated, service_role;

insert into players (id, org_id, slug, first_name, last_name)
  select ('50000000-0000-0000-0000-00000000000' || n)::uuid, org, 'p' || n, (array['Ann', 'Bo', 'Cy', 'Di', 'Ed'])[n], 'Rivera'
  from ids, generate_series(1, 5) n;
insert into officials (id, org_id, player_id)
  select ('60000000-0000-0000-0000-00000000000' || n)::uuid, org, ('50000000-0000-0000-0000-00000000000' || n)::uuid
  from ids, generate_series(1, 5) n;
insert into league_officials (league_id, official_id) select lg, id from ids, officials;
insert into venues (id, org_id, name) select '20000000-0000-0000-0000-000000000001', org, 'Riverside Park' from ids;
insert into courts (id, venue_id, name)
  select ('21000000-0000-0000-0000-00000000000' || n)::uuid, '20000000-0000-0000-0000-000000000001', 'Court ' || n
  from generate_series(1, 2) n;
insert into event_days (id, event_id, plays_on)
  select ('30000000-0000-0000-0000-00000000000' || n)::uuid, event, current_date + n from ids, generate_series(1, 2) n;
-- Games: 1 = night 1 court 1, 2 = night 1 court 2, 3 = night 2 court 1, 4 = night 2 court 2, 5 = no night or court,
-- 6 = played, night 2 court 2, 7 = cancelled
insert into matches (id, event_id, day_id, court_id, format, sets)
  select ('70000000-0000-0000-0000-00000000000' || x.n)::uuid, event,
    ('30000000-0000-0000-0000-00000000000' || x.d)::uuid, ('21000000-0000-0000-0000-00000000000' || x.c)::uuid, 'fixed', 1
  from ids, (values (1, 1, 1), (2, 1, 2), (3, 2, 1), (4, 2, 2), (5, null, null), (6, 2, 2), (7, 1, 1)) x(n, d, c);
update matches set result_status = 'confirmed', status = 'final' where id = '70000000-0000-0000-0000-000000000006';
update matches set status = 'cancelled' where id = '70000000-0000-0000-0000-000000000007';

-- Every game Ann; court 2 Bo; night 2 Cy; night 2 court 2 nobody; game 2 swapped to Di; the played game kept Ed
insert into ref_assignments (event_id, official_id, day_id, court_id, match_id)
  select event, f::uuid, d::uuid, c::uuid, m::uuid from ids, (values
    ('60000000-0000-0000-0000-000000000001', null, null, null),
    ('60000000-0000-0000-0000-000000000002', null, '21000000-0000-0000-0000-000000000002', null),
    ('60000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000002', null, null),
    (null, '30000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000002', null),
    ('60000000-0000-0000-0000-000000000004', null, null, '70000000-0000-0000-0000-000000000002'),
    ('60000000-0000-0000-0000-000000000005', null, null, '70000000-0000-0000-0000-000000000006')) x(f, d, c, m);

create function pg_temp.names(p_season uuid) returns text language sql as $$
  select coalesce(string_agg(right(match_id::text, 1) || ' ' || name, ', ' order by match_id), '') from public_refs(p_season);
$$;

select pg_temp.act('anon');
select pg_temp.check(pg_temp.names(season) = '1 Ann R., 2 Di R., 3 Cy R., 5 Ann R., 6 Ed R.', 'as refFor: ' || pg_temp.names(season)) from ids;

reset role;
update organizations set public_last_names = true;
select pg_temp.act('anon');
select pg_temp.check(pg_temp.names(season) like '1 Ann Rivera,%', 'full last names when set') from ids;
reset role;
update organizations set public_last_names = false;

-- Private at any level: nothing for visitors, full names for the admin
update seasons set is_private = true;
select pg_temp.act('anon');
select pg_temp.check(pg_temp.names(season) = '', 'private season') from ids;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a1');
select pg_temp.check(pg_temp.names(season) like '1 Ann Rivera,%', 'admin sees their private season') from ids;
reset role;
update seasons set is_private = false;
update leagues set is_private = true;
select pg_temp.act('anon');
select pg_temp.check(pg_temp.names(season) = '', 'private league') from ids;
reset role;
update leagues set is_private = false;
update organizations set is_private = true;
select pg_temp.act('anon');
select pg_temp.check(pg_temp.names(season) = '', 'private organization') from ids;

rollback;
