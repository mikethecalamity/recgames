-- One league becoming several and back, and deleting a league. Rolled back.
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
-- true if running the statement raises
create function pg_temp.fails(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  return true;
end;
$$;
-- Refused for lack of permission (not for some other error, like a duplicate address)
create function pg_temp.denied(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when insufficient_privilege then
  return true;
end;
$$;

insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a', 'orgowner@example.com', now()),
  ('00000000-0000-0000-0000-00000000000b', 'stranger@example.com', now()),
  ('00000000-0000-0000-0000-00000000000c', 'leagueadmin@example.com', now()),
  ('00000000-0000-0000-0000-00000000000d', 'otherorg@example.com', now()),
  ('00000000-0000-0000-0000-00000000000e', 'orgadmin@example.com', now());

create function pg_temp.lg(p text) returns uuid language sql as $$ select id from leagues where slug = p $$;
select pg_temp.act('service_role');
select create_organization('Harbor Rec', 'harbor', '00000000-0000-0000-0000-00000000000a', 'a');
select create_season(pg_temp.lg('harbor'), 'Spring', 'spring', null, null);
reset role;
insert into league_admins (league_id, user_id, role) select id, '00000000-0000-0000-0000-00000000000c', 'owner' from leagues;
insert into activity_log (league_id, action) select id, 'org_settings_saved' from leagues;

select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c');
select pg_temp.check(pg_temp.denied($q$select start_multiple_leagues((select id from organizations), 'Mine', 'mine')$q$), 'not for a league admin');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select pg_temp.check(pg_temp.fails($q$select start_multiple_leagues((select id from organizations), ' ', 'coed')$q$), 'the league needs a name');
select pg_temp.check(pg_temp.fails($q$select delete_league(pg_temp.lg('harbor'))$q$), 'the only league stays');
select pg_temp.check(pg_temp.fails($q$select start_multiple_leagues((select id from organizations), 'Spring', 'spring')$q$), 'nor an address its season uses');
select start_multiple_leagues((select id from organizations), 'Tuesday Coed', 'coed');
select pg_temp.check((select (name, slug::text, is_main, had_org_address) = ('Tuesday Coed', 'coed', false, true) from leagues), 'the first league gets its own name and address');
select pg_temp.check((select multiple_leagues from organizations), 'and more can be added');
update organizations set name = 'Harbor Rec';
select pg_temp.check((select name = 'Tuesday Coed' from leagues), 'which the organization''s name leaves alone');
select create_league((select id from organizations), 'Kids', 'kids');
select create_league((select id from organizations), 'Beach', 'beach');
select pg_temp.check(not pg_temp.fails($q$select create_season(pg_temp.lg('coed'), 'Kids', 'kids', null, null)$q$), 'its seasons no longer share addresses with leagues');
select pg_temp.check(pg_temp.fails($q$select create_league((select id from organizations), 'Spring', 'spring')$q$), 'a new league can''t take an old season link');
reset role;
insert into league_admins (league_id, user_id, role) values (pg_temp.lg('kids'), '00000000-0000-0000-0000-00000000000e', 'owner');
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select set_season_address((select id from seasons where slug = 'spring'), 'spring-27');
select pg_temp.check(pg_temp.fails($q$update organizations set multiple_leagues = false$q$), 'not back to one with several');
reset role;

select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000e');
select pg_temp.check(pg_temp.fails($q$select set_league_address(pg_temp.lg('kids'), 'spring-27')$q$), 'another league''s admin can''t take a season link');
select pg_temp.check(pg_temp.fails($q$select set_league_address(pg_temp.lg('kids'), 'spring')$q$), 'nor an older one');
select set_league_address(pg_temp.lg('kids'), 'juniors');
reset role;

select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c');
select pg_temp.check(pg_temp.denied($q$select delete_league(pg_temp.lg('coed'))$q$), 'a league admin can''t delete a league');
reset role;
select pg_temp.act('anon');
select pg_temp.check(pg_temp.denied($q$select delete_league(pg_temp.lg('coed'))$q$), 'nor can the public');
reset role;

-- Results and past seasons keep a league
insert into matches (event_id, result_status) select id, 'confirmed' from events where name = 'Spring';
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select pg_temp.check(pg_temp.fails($q$select delete_league(pg_temp.lg('coed'))$q$), 'not with results');
reset role;
update matches set result_status = 'none';
update seasons set archived_at = now() where slug = 'spring-27';
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select pg_temp.check(pg_temp.fails($q$select delete_league(pg_temp.lg('coed'))$q$), 'nor with past seasons');
reset role;
update seasons set archived_at = null;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select delete_league(pg_temp.lg('coed'));
select pg_temp.check((select count(*) from leagues) = 2 and not exists (select 1 from seasons), 'an unused league goes, with its seasons');
select pg_temp.check(not exists (select 1 from old_addresses where slug = 'spring'), 'and its old links');
select pg_temp.check(not pg_temp.fails($q$select set_league_address(pg_temp.lg('beach'), 'spring')$q$), 'so another league can use them');
select set_league_address(pg_temp.lg('spring'), 'beach');
select pg_temp.check((select count(*) from activity_log where action = 'org_settings_saved') = 1, 'the organization''s history stays');
select delete_league(pg_temp.lg('beach'));
update organizations set multiple_leagues = false;
select pg_temp.check((select is_main and not had_org_address and slug = 'juniors' from leagues), 'the league left becomes the organization''s');
select pg_temp.check((select name = 'Harbor Rec' from leagues), 'and takes its name');
update organizations set name = 'Harbor Sports';
select pg_temp.check((select name = 'Harbor Sports' from leagues), 'a new name for the organization is the league''s too');
reset role;

rollback;
