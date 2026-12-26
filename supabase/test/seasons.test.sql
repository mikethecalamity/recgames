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
savepoint start_from;
reset role;
insert into venues (id, org_id, name) values ('50000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Riverside Park');
insert into courts (id, venue_id, name) values ('51000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'Court 1');
update events set tiebreakers = '{point_diff}', set_format = 'best_of', sets_per_match = 5, scorecards_auto = true, show_captains = true,
  scorecard_lead = 30, weekdays = '{2}', regular_weeks = 9, schedule_rules = '{"meetings": 2, "locked": ["x"]}';
insert into event_venues (event_id, venue_id) select id, '50000000-0000-0000-0000-000000000001' from events;
insert into event_courts (event_id, court_id) select id, '51000000-0000-0000-0000-000000000001' from events;
insert into event_slots (event_id, weekday, starts_at) select id, 2, '19:00' from events;
insert into teams (season_id, name) select id, 'Otters' from seasons;
create function pg_temp.from_fall(p_slug text) returns uuid language sql as $$ select create_season_from('10000000-0000-0000-0000-000000000001',
  'Spring', p_slug, null, null, (select id from seasons where slug = 'fall-2026'), '[]') $$;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000b', 'stranger@example.com');
select pg_temp.check(pg_temp.fails($q$select pg_temp.from_fall('spring')$q$), 'a stranger can''t copy a season');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a', 'owner@example.com');
select pg_temp.from_fall('spring');
select pg_temp.check((select (tiebreakers, set_format::text, sets_per_match, scorecards_auto, show_captains, scorecard_lead, weekdays, regular_weeks,
    schedule_rules, playoffs) = ('{point_diff}'::text[], 'best_of', 5, true, true, 30, '{2}'::smallint[], 9, '{"meetings": 2}'::jsonb, '[]'::jsonb)
  from events e join seasons s on s.id = e.season_id where s.slug = 'spring'), 'its settings are copied, not its locks');
select pg_temp.check((select count(*) = 2 from event_venues) and (select count(*) = 2 from event_courts) and (select count(*) = 2 from event_slots)
  and (select count(*) = 1 from teams), 'so are its venues, courts and times, but not its teams');
select pg_temp.check((select is_private and archived_at is null from seasons where slug = 'spring'), 'it starts private and active');
select pg_temp.check(pg_temp.fails($q$select create_season_from('10000000-0000-0000-0000-000000000001', 'No', 'no', null, null, gen_random_uuid(), null)$q$)
  and not exists (select 1 from seasons where slug = 'no'), 'a season from elsewhere is refused, and nothing is made');
reset role;
rollback to savepoint start_from;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a', 'owner@example.com');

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
reset role;
insert into teams (id, season_id, name) select 'c0000000-0000-0000-0000-0000000000c1', id, 'Otters' from seasons where slug = 'kept';
insert into players (id, org_id, slug, first_name, active) select 'c0000000-0000-0000-0000-0000000000c2', org_id, 'kit', 'Kit', false
  from leagues where id = '10000000-0000-0000-0000-000000000001';
insert into players (id, org_id, slug, first_name, active) select 'c0000000-0000-0000-0000-0000000000c3', org_id, 'gone', 'Gone', false
  from leagues where id = '10000000-0000-0000-0000-000000000001';
insert into player_contacts (player_id, org_id, email) select 'c0000000-0000-0000-0000-0000000000c2', org_id, 'kit@example.com'
  from leagues where id = '10000000-0000-0000-0000-000000000001';
insert into team_players (team_id, season_id, player_id) select 'c0000000-0000-0000-0000-0000000000c1', s.id, p.id
  from seasons s, players p where s.slug = 'kept' and p.slug in ('kit', 'gone');
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a', 'owner@example.com');
select set_season_archived((select id from seasons where slug = 'kept'), false);
select pg_temp.check((select active from players where id = 'c0000000-0000-0000-0000-0000000000c2'), 'unarchiving makes its players active');
select pg_temp.check((select not active from players where id = 'c0000000-0000-0000-0000-0000000000c3'), 'but not one who was removed');
select pg_temp.check(auto_archive_seasons('10000000-0000-0000-0000-000000000001') = 1, 'one season archived');
select pg_temp.check(auto_archive_seasons('10000000-0000-0000-0000-000000000001') = 0, 'running it again changes nothing');
select pg_temp.check((select archived_at is not null from seasons where slug = 'old'), 'the old season is archived');
select pg_temp.check((select bool_and(archived_at is null) from seasons where slug in ('recent', 'undated', 'kept', 'fall-2026')), 'the others stay active');
select set_season_archived((select id from seasons where slug = 'kept'), true);
select pg_temp.check((select archived_at is not null and not keep_active from seasons where slug = 'kept'), 'an admin can archive by hand');
reset role;

-- A new match format: games without a score take it, scored ones keep theirs, and it can't go below them
create temp table fmt on commit drop as select e.id as ev, e.league_id as lg from events e join seasons s on s.id = e.season_id where s.slug = 'fall-2026';
grant select on fmt to authenticated;
update leagues set set_format = 'fixed', sets_per_match = 3 where id = (select lg from fmt);
update events set set_format = null, sets_per_match = null where id = (select ev from fmt);
insert into brackets (event_id, key, name) select ev, 'x', 'X' from fmt;
insert into matches (event_id, round, format, sets, result_status, status, bracket_id, bracket_key) select ev, r, 'fixed', 3, res::result_status, st::match_status, b.id, case when po then 'x:F1' end
  from fmt cross join (values (901, 'none', 'scheduled', false), (902, 'confirmed', 'final', false), (903, 'confirmed', 'forfeit', false), (904, 'none', 'scheduled', true)) v(r, res, st, po)
  left join brackets b on b.event_id = ev and po;
create function pg_temp.fmts() returns text language sql as $$ select string_agg(m.format::text || m.sets, ' ' order by round) from matches m, fmt where event_id = ev and round > 900 $$;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a', 'owner@example.com');
update leagues set sets_per_match = 5 where id = (select lg from fmt);
select pg_temp.check(pg_temp.fmts() = 'fixed5 fixed3 fixed3 fixed3', 'a league''s change reaches a season that follows it: ' || pg_temp.fmts());
update events set set_format = 'best_of', sets_per_match = 3 where id = (select ev from fmt);
select pg_temp.check(pg_temp.fmts() = 'best_of3 fixed3 fixed3 fixed3', 'so does its own');
update leagues set sets_per_match = 7 where id = (select lg from fmt);
select pg_temp.check(pg_temp.fmts() = 'best_of3 fixed3 fixed3 fixed3', 'then the league''s doesn''t');
select pg_temp.check(pg_temp.fails($q$update events set sets_per_match = 1 where id = (select ev from fmt)$q$), 'not below a scored game');
reset role;
delete from matches where round = 902;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a', 'owner@example.com');
update events set sets_per_match = 1 where id = (select ev from fmt);
select pg_temp.check(pg_temp.fmts() = 'best_of1 fixed3 fixed3', 'a forfeit''s sets don''t hold it back');
reset role;

rollback;
