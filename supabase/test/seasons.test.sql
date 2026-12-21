-- Seasons, team imports and who can read them. Rolled back at the end. Made-up names only.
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

insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a', 'owner@example.com', now()),
  ('00000000-0000-0000-0000-00000000000b', 'stranger@example.com', now());
insert into organizations (id, slug, name) values ('a0000000-0000-0000-0000-000000000001', 'sandbar', 'Sandbar Volleyball');
insert into leagues (id, org_id, is_main, slug, name) values ('10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', true, 'sandbar', 'Sandbar Volleyball');
insert into league_admins values ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner');
insert into players (id, org_id, slug, first_name, last_name) values
  ('20000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'ada-lovelace', 'Ada', 'Lovelace');
insert into player_contacts (player_id, email) values ('20000000-0000-0000-0000-000000000001', 'ada@example.com');

-- A stranger can't create a season
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000b', 'stranger@example.com');
select pg_temp.check(pg_temp.fails($q$select create_season('10000000-0000-0000-0000-000000000001', 'Fall', 'fall', null, null)$q$),
  'a stranger can''t create a season');
reset role;

-- The owner can; the season starts private and gets its event
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a', 'owner@example.com');
select create_season('10000000-0000-0000-0000-000000000001', 'Fall 2026', 'fall-2026', null, null);
select pg_temp.check((select is_private from seasons where slug = 'fall-2026'), 'new seasons are private');
select pg_temp.check((select count(*) from events e join seasons s on s.id = e.season_id where s.slug = 'fall-2026' and e.kind = 'season') = 1,
  'the season has its event');
select pg_temp.check(pg_temp.fails($q$select create_season('10000000-0000-0000-0000-000000000001', 'Again', 'fall-2026', null, null)$q$),
  'a taken season address is refused');
select pg_temp.check(pg_temp.fails($q$select create_season('10000000-0000-0000-0000-000000000001', 'Bad', 'Not A Slug', null, null)$q$),
  'a bad season address is refused');

-- Import: new players, an existing one reused, divisions created
select import_teams((select id from seasons where slug = 'fall-2026'), $j$[
  {"name": "Net Ninjas", "division": "A", "players": [
    {"player_id": "20000000-0000-0000-0000-000000000001", "first_name": "Ada", "last_name": "Lovelace", "captain": true},
    {"first_name": "Grace", "last_name": "Hopper", "email": "Grace@Example.com", "phone": "5550100100", "captain": false}]},
  {"name": "Spike Girls", "division": "A", "players": [{"first_name": "Alan", "last_name": "Turing", "captain": true}]}
]$j$::jsonb);
select pg_temp.check((select count(*) from teams) = 2, 'two teams created');
select pg_temp.check((select count(*) from divisions) = 1, 'one division created');
select pg_temp.check((select count(*) from players) = 3, 'Ada reused, two new players');
select pg_temp.check((select count(*) from team_players where is_captain) = 2, 'captains kept');
select pg_temp.check((select email from player_contacts c join players p on p.id = c.player_id where p.slug = 'grace-hopper') = 'grace@example.com',
  'email lowercased and stored');

-- A player can't end up on two teams
select pg_temp.check(pg_temp.fails($q$select import_teams((select id from seasons where slug = 'fall-2026'),
  '[{"name": "Third", "players": [{"player_id": "20000000-0000-0000-0000-000000000001", "first_name": "Ada"}]}]'::jsonb)$q$),
  'a player on two teams is refused');
select pg_temp.check((select count(*) from teams) = 2, 'the refused import changed nothing');
-- A new player with an email that's taken is refused
select pg_temp.check(pg_temp.fails($q$select import_teams((select id from seasons where slug = 'fall-2026'),
  '[{"name": "Fourth", "players": [{"first_name": "Ada", "last_name": "Two", "email": "ada@example.com"}]}]'::jsonb)$q$),
  'a taken email is refused');
reset role;

-- A stranger can't import
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000b', 'stranger@example.com');
select pg_temp.check(pg_temp.fails($q$select import_teams((select id from seasons where slug = 'fall-2026'), '[]'::jsonb)$q$),
  'a stranger can''t import teams');
reset role;

-- Public: a private season is hidden; once public its teams show, contacts never do
select pg_temp.act('anon');
select pg_temp.check((select count(*) from teams) = 0, 'a private season''s teams are hidden');
reset role;
update seasons set is_private = false;
select pg_temp.act('anon');
select pg_temp.check((select count(*) from teams) = 2, 'a public season''s teams are readable');
select pg_temp.check((select count(*) from team_players) = 3, 'a public season''s rosters are readable');
select pg_temp.check((select count(*) from player_contacts) = 0, 'contacts are never public');
reset role;

-- Archive: ended over a month ago archives itself; recent, undated and unarchived-by-hand ones don't
reset role;
insert into seasons (league_id, slug, name, ends_on) values
  ('10000000-0000-0000-0000-000000000001', 'old', 'Old', current_date - 60),
  ('10000000-0000-0000-0000-000000000001', 'recent', 'Recent', current_date - 5),
  ('10000000-0000-0000-0000-000000000001', 'undated', 'Undated', null),
  ('10000000-0000-0000-0000-000000000001', 'kept', 'Kept', current_date - 60);
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000b', 'stranger@example.com');
select pg_temp.check(pg_temp.fails($q$select auto_archive_seasons('10000000-0000-0000-0000-000000000001')$q$), 'a stranger can''t auto-archive');
select pg_temp.check(pg_temp.fails($q$select set_season_archived((select id from seasons where slug = 'old'), true)$q$), 'a stranger can''t archive');
select pg_temp.check(pg_temp.fails($q$update seasons set archived_at = now()$q$), 'archived_at isn''t updatable directly');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a', 'owner@example.com');
select pg_temp.check(pg_temp.fails($q$update seasons set archived_at = now()$q$), 'not even an admin updates archived_at directly');
select set_season_archived((select id from seasons where slug = 'kept'), true);
select set_season_archived((select id from seasons where slug = 'kept'), false);
select pg_temp.check(auto_archive_seasons('10000000-0000-0000-0000-000000000001') = 1, 'one season archived');
select pg_temp.check(auto_archive_seasons('10000000-0000-0000-0000-000000000001') = 0, 'running it again changes nothing');
select pg_temp.check((select archived_at is not null from seasons where slug = 'old'), 'the old season is archived');
select pg_temp.check((select bool_and(archived_at is null) from seasons where slug in ('recent', 'undated', 'kept', 'fall-2026')), 'the others stay active');
select set_season_archived((select id from seasons where slug = 'kept'), true);
select pg_temp.check((select archived_at is not null and not keep_active from seasons where slug = 'kept'), 'an admin can archive by hand');
reset role;

rollback;
