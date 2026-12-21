-- Player features: custom fields, dismissals, merging duplicates, photo bucket. Rolled back at the end. Made-up names only.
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
create function pg_temp.fails(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  return true;
end;
$$;
create function pg_temp.denied(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when insufficient_privilege then
  return true;
end;
$$;

insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a', 'staff@example.com', now()),
  ('00000000-0000-0000-0000-00000000000b', 'stranger@example.com', now()),
  ('00000000-0000-0000-0000-00000000000d', 'otherorg@example.com', now());
insert into organizations (id, slug, name) values
  ('a0000000-0000-0000-0000-000000000001', 'sandbar', 'Sandbar Volleyball'),
  ('a0000000-0000-0000-0000-000000000002', 'pinehall', 'Pine Hall');
insert into leagues (id, org_id, is_main, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', true, 'sandbar', 'Sandbar Volleyball'),
  ('10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000002', true, 'pinehall', 'Pine Hall');
insert into league_admins values ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'admin');
insert into org_admins (org_id, user_id, role) values ('a0000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000d', 'owner');

-- Fixtures: keep (K), dupe (D), a third player (T) with a conflict rule against D, a player in another organization (X)
insert into players (id, org_id, slug, first_name, last_name, active) values
  ('20000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'ada-lovelace', 'Ada', '', false),
  ('20000000-0000-0000-0000-00000000000b', 'a0000000-0000-0000-0000-000000000001', 'ada-l', 'Ada', 'Lovelace', true),
  ('20000000-0000-0000-0000-00000000000c', 'a0000000-0000-0000-0000-000000000001', 'grace-hopper', 'Grace', 'Hopper', true),
  ('20000000-0000-0000-0000-00000000000e', 'a0000000-0000-0000-0000-000000000002', 'alan-turing', 'Alan', 'Turing', true);
insert into player_field_values (player_id, values) values
  ('20000000-0000-0000-0000-00000000000a', '{"f1": 4}'), ('20000000-0000-0000-0000-00000000000b', '{"f1": 9, "f2": "x"}');
update players set photo_path = 'a0000000-0000-0000-0000-000000000001/dupe-1.jpg' where slug = 'ada-l';
insert into player_contacts (player_id, email) values ('20000000-0000-0000-0000-00000000000a', null) on conflict do nothing;
insert into player_contacts (player_id, phone, email) values ('20000000-0000-0000-0000-00000000000b', '5550100100', 'ada@example.com');
insert into player_conflicts (org_id, player_a, player_b, note) values
  ('a0000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-00000000000c', 'carpool'),
  ('a0000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000b', 'themselves');
insert into officials (org_id, player_id) values ('a0000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-00000000000b');
insert into seasons (id, league_id, slug, name) values ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'fall', 'Fall');
insert into teams (id, season_id, name) values ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'Net Ninjas');
insert into team_players (team_id, season_id, player_id, is_captain)
  values ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-00000000000b', true);

-- Permissions: only the service role merges
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a', 'staff@example.com');
select pg_temp.check(pg_temp.denied($q$select merge_players('20000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000b')$q$),
  'staff can''t call merge_players directly');
-- Custom fields and dismissals: staff of the organization only
insert into custom_fields (org_id, name, type) values ('a0000000-0000-0000-0000-000000000001', 'DUPR', 'number');
select pg_temp.check((select count(*) from custom_fields) = 1, 'staff manage their organization''s custom fields');
select pg_temp.check(pg_temp.fails($q$insert into custom_fields (org_id, name, type) values ('a0000000-0000-0000-0000-000000000002', 'DUPR', 'number')$q$),
  'staff can''t add fields to another organization');
select pg_temp.check(pg_temp.fails($q$insert into custom_fields (org_id, name, type, options) values ('a0000000-0000-0000-0000-000000000001', 'Bad', 'text', '{a}')$q$),
  'only choice fields have options');
insert into player_merge_dismissals (org_id, player_a, player_b)
  values ('a0000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000c');
select pg_temp.check(pg_temp.fails($q$insert into player_merge_dismissals (org_id, player_a, player_b)
  values ('a0000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-00000000000c', '20000000-0000-0000-0000-00000000000e')$q$),
  'a dismissal can''t span organizations');
select pg_temp.check((select count(*) from player_field_values) = 2, 'staff read their organization''s custom field values');
select pg_temp.check(pg_temp.fails($q$insert into player_field_values (player_id, values) values ('20000000-0000-0000-0000-00000000000e', '{}')$q$),
  'staff can''t write field values for another organization''s player');
reset role;

select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000b', 'stranger@example.com');
select pg_temp.check((select count(*) from player_field_values) = 0, 'a stranger can''t read custom field values');
select pg_temp.check((select count(*) from custom_fields) = 0, 'a stranger sees no custom fields');
select pg_temp.check((select count(*) from player_merge_dismissals) = 0, 'a stranger sees no dismissals');
select pg_temp.check(pg_temp.fails($q$insert into custom_fields (org_id, name, type) values ('a0000000-0000-0000-0000-000000000001', 'Sneaky', 'text')$q$),
  'a stranger can''t add custom fields');
reset role;
select pg_temp.act('anon');
select pg_temp.check((select count(*) from player_field_values) = 0, 'anon can''t read custom field values');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000d', 'otherorg@example.com');
select pg_temp.check((select count(*) from player_field_values) = 0, 'another organization''s admin sees no field values');
select pg_temp.check((select count(*) from custom_fields) = 0, 'another organization''s admin sees no custom fields');
select pg_temp.check((select count(*) from player_merge_dismissals) = 0, 'another organization''s admin sees no dismissals');
reset role;

-- The photo bucket is public and only takes images
select pg_temp.check((select public and file_size_limit = 5242880 from storage.buckets where id = 'player-photos'), 'the photo bucket is public with a size limit');

-- Merge across organizations is refused
select pg_temp.act('service_role');
select pg_temp.check(pg_temp.fails($q$select merge_players('20000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000e')$q$),
  'players of two organizations can''t be merged');
select pg_temp.check(pg_temp.fails($q$select merge_players('20000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000a')$q$),
  'a player can''t be merged into themselves');

-- Merge D (b) into K (a)
select pg_temp.check(merge_players('20000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000b') is null,
  'the dupe''s photo is adopted, so nothing to delete from storage');
select pg_temp.check((select count(*) from players where slug = 'ada-l') = 0, 'the duplicate is gone');
select pg_temp.check((select last_name from players where slug = 'ada-lovelace') = 'Lovelace', 'a blank last name is filled in');
select pg_temp.check((select photo_path from players where slug = 'ada-lovelace') = 'a0000000-0000-0000-0000-000000000001/dupe-1.jpg', 'the photo is adopted');
select pg_temp.check((select values from player_field_values where player_id = '20000000-0000-0000-0000-00000000000a') = '{"f1": 4, "f2": "x"}', 'field values merge, kept player wins');
select pg_temp.check((select active from players where slug = 'ada-lovelace'), 'active if either was');
select pg_temp.check((select email from player_contacts where player_id = '20000000-0000-0000-0000-00000000000a') = 'ada@example.com'
  and (select phone from player_contacts where player_id = '20000000-0000-0000-0000-00000000000a') = '5550100100', 'contact info moves over');
select pg_temp.check((select player_id from team_players where is_captain) = '20000000-0000-0000-0000-00000000000a', 'the roster spot moves');
select pg_temp.check((select player_id from officials) = '20000000-0000-0000-0000-00000000000a', 'the official row moves');
select pg_temp.check((select count(*) from player_conflicts) = 1
  and (select player_a from player_conflicts) = '20000000-0000-0000-0000-00000000000a'
  and (select player_b from player_conflicts) = '20000000-0000-0000-0000-00000000000c', 'conflict rules move; a rule between the two disappears');

-- Same-season and both-officials refusals
insert into players (id, org_id, slug, first_name) values ('20000000-0000-0000-0000-00000000000f', 'a0000000-0000-0000-0000-000000000001', 'ada-3', 'Ada');
insert into teams (id, season_id, name) values ('40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', 'Spike Girls');
insert into team_players (team_id, season_id, player_id) values ('40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-00000000000f');
select pg_temp.check(pg_temp.fails($q$select merge_players('20000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000f')$q$),
  'two players on teams in the same season can''t be merged');
delete from team_players where player_id = '20000000-0000-0000-0000-00000000000f';
insert into officials (org_id, player_id) values ('a0000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-00000000000f');
select pg_temp.check(pg_temp.fails($q$select merge_players('20000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000f')$q$),
  'two officials can''t be merged');
reset role;

rollback;
