-- Web addresses: old ones keep leading to the same place until reused, and who may change what. Rolled back at the end.
begin;
create function pg_temp.act(p_role text, p_sub uuid default null, p_email text default null) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('role', p_role, 'sub', p_sub, 'email', p_email)::text, true);
  execute format('set local role %I', p_role);
end;
$$;
create function pg_temp.check(p_ok boolean, p_what text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_what; end if;
end;
$$;
create function pg_temp.code(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate;
end;
$$;

insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a', 'owner@example.com', now()),
  ('00000000-0000-0000-0000-00000000000b', 'stranger@example.com', now()),
  ('00000000-0000-0000-0000-00000000000c', 'kick@example.com', now()),
  ('00000000-0000-0000-0000-00000000000d', 'main@example.com', now());
select pg_temp.act('service_role');
select create_organization('Harbor Rec', 'harbor', '00000000-0000-0000-0000-00000000000a', 'a');
select create_organization('Pine Hall', 'pine', '00000000-0000-0000-0000-00000000000b', 'b');
reset role;
create temp table ids as select o.id as org, l.id as main from organizations o join leagues l on l.org_id = o.id where o.slug = 'harbor';
grant select on ids to public;
update organizations set multiple_leagues = true where slug = 'harbor';

select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a', 'owner@example.com');
create temp table s as select create_season((select main from ids), 'Fall', 'fall', null, null) as a,
  create_season((select main from ids), 'Spring', 'spring', null, null) as b, create_league((select org from ids), 'Coed', 'coed') as l;
grant select on s to public;

-- Seasons
select set_season_address((select a from s), 'autumn');
select pg_temp.check((select season_id from old_addresses where slug = 'fall') = (select a from s), 'the old address leads to the season');
select set_season_address((select a from s), 'fall-26');
select pg_temp.check((select count(*) from old_addresses where season_id = (select a from s)) = 2, 'every old address is kept');
select set_season_address((select a from s), 'autumn');
select pg_temp.check((select array_agg(slug::text order by slug) from old_addresses where season_id = (select a from s)) = '{fall,fall-26}',
  'going back to an old address makes it the live one again');
select set_season_address((select b from s), 'fall');
select pg_temp.check(not exists (select 1 from old_addresses where slug = 'fall'), 'a reused address stops leading to the old season');
select pg_temp.check(pg_temp.code($q$select set_season_address((select b from s), 'autumn')$q$) = '23505', 'an address in use is refused');
select pg_temp.check(pg_temp.code($q$select set_season_address((select b from s), 'coed')$q$) = '23505', 'so is another league''s');
select pg_temp.check(pg_temp.code($q$select set_season_address((select b from s), 'No Good')$q$) = '22023', 'and one with odd characters');
select create_season((select main from ids), 'New', 'fall-26', null, null);
select pg_temp.check(not exists (select 1 from old_addresses where slug = 'fall-26'), 'a new season can take an old address too');

-- Leagues
select set_league_address((select l from s), 'sunday');
select pg_temp.check((select league_id from old_addresses where slug = 'coed' and season_id is null) = (select l from s), 'a league''s old address is kept');
select pg_temp.check(pg_temp.code($q$select set_league_address((select l from s), 'autumn')$q$) = '23505', 'a league can''t take a main season''s address');
select pg_temp.check(pg_temp.code($q$select set_league_address((select main from ids), 'x')$q$) = '42501', 'the main league has no address of its own');

-- An admin of one league can't take another league's old links; an organization admin can
create temp table k as select create_league((select org from ids), 'Kickball', 'kick') as l;
grant select on k to public;
reset role;
insert into league_admins (league_id, user_id, role) values
  ((select l from k), '00000000-0000-0000-0000-00000000000c', 'owner'), ((select main from ids), '00000000-0000-0000-0000-00000000000d', 'owner');
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a', 'owner@example.com');
select set_season_address((select b from s), 'spring-27');
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c', 'kick@example.com');
select pg_temp.check(pg_temp.code($q$select set_league_address((select l from k), 'coed')$q$) = '23505', 'not another league''s old address');
select pg_temp.check(pg_temp.code($q$select set_league_address((select l from k), 'fall')$q$) = '23505', 'nor an old one of a main season');
select pg_temp.check(pg_temp.code($q$select set_league_address((select l from k), 'kickers')$q$) = 'ok', 'a free one is fine');
select pg_temp.check(pg_temp.code($q$select create_season((select l from k), 'Coed', 'coed', null, null)$q$) = 'ok', 'their own seasons don''t share those addresses');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000d', 'main@example.com');
select pg_temp.check(pg_temp.code($q$select create_season((select main from ids), 'Coed', 'coed', null, null)$q$) = '23505', 'nor may a main season take it');
select pg_temp.check(pg_temp.code($q$select set_season_address((select b from s), 'fall')$q$) = 'ok', 'a league reuses its own old ones');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a', 'owner@example.com');
select pg_temp.check(pg_temp.code($q$select create_season((select main from ids), 'Coed', 'kick', null, null)$q$) = 'ok', 'an organization admin may');

-- Nobody writes these directly, and an organization can't change its own address
select pg_temp.check(pg_temp.code($q$update organizations set slug = 'x'$q$) = '42501', 'no direct organization address');
select pg_temp.check(pg_temp.code($q$update seasons set slug = 'x'$q$) = '42501', 'no direct season address');
select pg_temp.check(pg_temp.code($q$delete from old_addresses$q$) = '42501', 'old addresses are read only');
select pg_temp.check(pg_temp.code($q$insert into address_requests select org, 'x', null, 'me' from ids$q$) = '42501', 'requests go through the server');
select pg_temp.check(pg_temp.code($q$select approve_org_address((select org from ids), 'x')$q$) = '42501', 'no approving your own');

-- Private things don't show through their old addresses
update seasons set is_private = true where id = (select b from s);
select set_season_address((select b from s), 'hidden');
reset role;
select pg_temp.act('anon');
select pg_temp.check(not exists (select 1 from old_addresses where slug = 'fall'), 'a private season''s old address is hidden');
select pg_temp.check(exists (select 1 from old_addresses where slug = 'coed'), 'a public league''s isn''t');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000b', 'stranger@example.com');
select pg_temp.check(pg_temp.code($q$select set_season_address((select a from s), 'mine')$q$) = '42501', 'strangers can''t change a season''s');
select pg_temp.check(pg_temp.code($q$select set_league_address((select l from s), 'mine')$q$) = '42501', 'or a league''s');
reset role;

-- Organizations: only what was requested, and an old address stays theirs
select pg_temp.act('service_role');
select pg_temp.check(pg_temp.code($q$select approve_org_address((select org from ids), 'harbor-rec')$q$) = 'P0002', 'nothing changes without a request');
insert into address_requests (org_id, slug, requested_by) select org, 'harbor-rec', 'owner@example.com' from ids;
select approve_org_address((select org from ids), 'harbor-rec');
select pg_temp.check((select slug from organizations where id = (select org from ids)) = 'harbor-rec', 'approved');
select pg_temp.check((select slug from leagues where id = (select main from ids)) = 'harbor-rec', 'the main league follows');
select pg_temp.check((select org_id from old_addresses where slug = 'harbor' and league_id is null) = (select org from ids), 'the old address leads to it');
select pg_temp.check(not exists (select 1 from address_requests), 'the request is done');
insert into address_requests (org_id, slug, requested_by) select org, 'coed', 'owner@example.com' from ids;
select approve_org_address((select org from ids), 'coed');
select pg_temp.check((select league_id from old_addresses where slug = 'coed' and season_id is null) = (select l from s),
  'an organization''s new address leaves a league''s old links alone');
select pg_temp.check(pg_temp.code($q$select create_organization('Copy', 'harbor', '00000000-0000-0000-0000-00000000000b', 'b')$q$) = '23505',
  'nobody else can take an old organization address');
insert into address_requests (org_id, slug, requested_by) select org, 'pine', 'owner@example.com' from ids;
select pg_temp.check(pg_temp.code($q$select approve_org_address((select org from ids), 'pine')$q$) = '23505', 'or one in use');
reset role;
rollback;
