-- Row-level security and the save functions, run as each kind of user. Everything is rolled back at the end.
-- Made-up names only.
begin;

-- A helper to act as someone: anon, a signed-in user, or the server's secret key
create function pg_temp.act(p_role text, p_sub uuid default null) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    case when p_sub is null then json_build_object('role', p_role)::text
         else json_build_object('role', p_role, 'sub', p_sub)::text end, true);
  execute format('set local role %I', p_role);
end;
$$;

create function pg_temp.expect_error(p_sql text, p_like text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm not like p_like then
      raise exception 'Expected an error like "%" from %, got "%"', p_like, p_sql, sqlerrm;
    end if;
    return;
  end;
  raise exception 'Expected an error like "%" from %, but it worked', p_like, p_sql;
end;
$$;

create function pg_temp.check(p_ok boolean, p_what text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_what; end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Setup (as the database owner)
-- ---------------------------------------------------------------------------
insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a', 'admin@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'stranger@example.com');

insert into organizations (id, slug, name) values ('a0000000-0000-0000-0000-000000000001', 'sandbar', 'Sandbar Volleyball');
insert into leagues (id, org_id, is_main, slug, name) values ('10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', true, 'sandbar', 'Sandbar Volleyball');
insert into league_admins values ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner');
insert into seasons (id, league_id, slug, name, is_private)
  values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '2027-spring', 'Spring 2027', true);
insert into events (id, league_id, season_id, name)
  values ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Spring 2027');
insert into teams (id, season_id, name) values
  ('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Otters'),
  ('40000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', 'Herons'),
  ('40000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000001', 'Badgers'),
  ('40000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000001', 'Foxes');
insert into players (id, org_id, slug, first_name, last_name) values
  ('50000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'ava-stone', 'Ava', 'Stone'),
  ('50000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000001', 'ben-okafor', 'Ben', 'Okafor');
insert into player_contacts values ('50000000-0000-0000-0000-000000000001', '5550100101', 'ava@example.com');
insert into team_players (team_id, season_id, player_id, is_captain)
  values ('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', true);

-- A player can't be on two teams in one season
select pg_temp.expect_error($$insert into team_players (team_id, season_id, player_id)
  values ('40000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001')$$,
  '%duplicate key%');
-- Conflict rules are stored in a fixed order
select pg_temp.expect_error($$insert into player_conflicts (org_id, player_a, player_b) values ('a0000000-0000-0000-0000-000000000001',
  '50000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000001')$$, '%check constraint%');

-- ---------------------------------------------------------------------------
-- Private seasons and contact info
-- ---------------------------------------------------------------------------
select pg_temp.act('anon');
select pg_temp.check((select count(*) from leagues) = 1, 'the public sees a public league');
select pg_temp.check((select count(*) from seasons) = 0, 'the public can''t see a private season');
select pg_temp.check((select count(*) from teams) = 0, 'the public can''t see a private season''s teams');
select pg_temp.check((select count(*) from player_contacts) = 0, 'the public never sees contact info');
reset role;

select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select count(*) from seasons) = 0, 'a stranger can''t see a private season');
select pg_temp.check((select count(*) from player_contacts) = 0, 'a stranger never sees contact info');
update leagues set name = 'Taken over';
select pg_temp.check((select count(*) from leagues where name = 'Taken over') = 0, 'a stranger can''t rename a league');
select pg_temp.expect_error($$select save_schedule('30000000-0000-0000-0000-000000000001', '[]')$$, 'Only league admins%');
reset role;

select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select pg_temp.check((select count(*) from seasons) = 1, 'admins see their private season');
select pg_temp.check((select count(*) from player_contacts) = 1, 'admins see contact info');
reset role;

update seasons set is_private = false;
select pg_temp.act('anon');
select pg_temp.check((select count(*) from teams) = 4, 'the public sees a public season''s teams');
select pg_temp.check((select count(*) from player_contacts) = 0, 'still no contact info for the public');
reset role;

-- ---------------------------------------------------------------------------
-- save_schedule and save_match_result (regular season)
-- ---------------------------------------------------------------------------
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select pg_temp.check(save_schedule('30000000-0000-0000-0000-000000000001', '[
  {"round": 1, "home_team_id": "40000000-0000-0000-0000-000000000001", "away_team_id": "40000000-0000-0000-0000-000000000002"},
  {"round": 1, "home_team_id": "40000000-0000-0000-0000-000000000003", "away_team_id": "40000000-0000-0000-0000-000000000004"}
]') = 2, 'save_schedule adds the games');
select pg_temp.check((select count(*) from activity_log where action = 'schedule_saved') = 1, 'saving a schedule is logged');
reset role;
select pg_temp.check((select count(distinct payload ->> 'at') from realtime.sent where topic = 'event:30000000-0000-0000-0000-000000000001') = 1,
  'one schedule save is heard as one change');

select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_error($$select save_schedule('30000000-0000-0000-0000-000000000001',
  '[{"round": 1, "home_team_id": "40000000-0000-0000-0000-000000000001", "away_team_id": "99999999-0000-0000-0000-000000000000"}]')$$,
  '%isn''t in this season%');

select save_match_result(id, '[{"home":25,"away":20},{"home":22,"away":25},{"home":25,"away":23}]')
from matches where home_team_id = '40000000-0000-0000-0000-000000000001';
select pg_temp.check((select home_sets = 2 and away_sets = 1 and home_points = 72 and away_points = 68 and status = 'final'
  and result_status = 'confirmed' and winner_team_id = '40000000-0000-0000-0000-000000000001'
  from matches where home_team_id = '40000000-0000-0000-0000-000000000001'), 'a full three-set result is final with totals');
select pg_temp.check((select count(*) from match_sets) = 3, 'the sets are saved');
select pg_temp.check((select count(*) from activity_log where action = 'result_admin') = 1, 'admin results are logged');

-- Part of a match: saved, not final
select save_match_result(id, '[{"home":25,"away":20}]') from matches where home_team_id = '40000000-0000-0000-0000-000000000003';
select pg_temp.check((select status = 'scheduled' and winner_team_id is null and home_sets = 1
  from matches where home_team_id = '40000000-0000-0000-0000-000000000003'), 'an unfinished result stays scheduled');

select pg_temp.expect_error($$select save_match_result(id, '[{"home":20,"away":20}]') from matches
  where home_team_id = '40000000-0000-0000-0000-000000000003'$$, '%can''t be a tie%');
select pg_temp.expect_error($$select save_match_result(id, '[{"home":25,"away":1},{"home":25,"away":1},{"home":25,"away":1},{"home":25,"away":1}]')
  from matches where home_team_id = '40000000-0000-0000-0000-000000000003'$$, '%at most 3 sets%');

-- Results don't change by plain updates, even for admins; moving a game does
select pg_temp.expect_error($$update matches set home_sets = 3$$, '%permission denied%');
update matches set note = 'Moved to court 2' where home_team_id = '40000000-0000-0000-0000-000000000003';
select pg_temp.check((select note is not null from matches where home_team_id = '40000000-0000-0000-0000-000000000003'), 'admins can move games');

-- A schedule can't be rebuilt once there are scores
select pg_temp.expect_error($$select save_schedule('30000000-0000-0000-0000-000000000001', '[]')$$, 'Games already have results');
select pg_temp.check((select count(*) from matches) = 2, 'played games are still there');
reset role;

-- Captains mode through the server (secret key): entered, then confirmed
select pg_temp.act('service_role');
select save_match_result(id, '[{"home":25,"away":20},{"home":25,"away":20},{"home":20,"away":25}]', 'final', null, 'entered',
  '40000000-0000-0000-0000-000000000003') from matches where home_team_id = '40000000-0000-0000-0000-000000000003';
select pg_temp.check((select result_status = 'entered' and entered_by_team_id = '40000000-0000-0000-0000-000000000003'
  from matches where home_team_id = '40000000-0000-0000-0000-000000000003'), 'a captain''s score waits for the other team');
reset role;

-- Forfeits
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select save_match_result(id, null, 'forfeit', 'away') from matches where home_team_id = '40000000-0000-0000-0000-000000000003';
select pg_temp.check((select status = 'forfeit' and away_sets = 3 and home_sets = 0 and winner_team_id = '40000000-0000-0000-0000-000000000004'
  from matches where home_team_id = '40000000-0000-0000-0000-000000000003'), 'a forfeit gives the winner every set');
reset role;

-- ---------------------------------------------------------------------------
-- Brackets: Finals (4 teams, best of 3) with the semifinal losers in a linked Toilet Bowl (best of 1)
-- ---------------------------------------------------------------------------
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select pg_temp.check(save_brackets('30000000-0000-0000-0000-000000000001',
  '[{"key":"finals","name":"Finals","kind":"single","best_of":3},{"key":"toilet-bowl","name":"Toilet Bowl","kind":"single","best_of":1}]',
  '[
    {"key":"finals:W1-1","bracket":"finals","part":"winners","round":1,"position":1,
     "home_team_id":"40000000-0000-0000-0000-000000000001","away_team_id":"40000000-0000-0000-0000-000000000004",
     "winner_to":"finals:W2-1","winner_to_side":"home","loser_to":"toilet-bowl:W1-1","loser_to_side":"home"},
    {"key":"finals:W1-2","bracket":"finals","part":"winners","round":1,"position":2,
     "home_team_id":"40000000-0000-0000-0000-000000000002","away_team_id":"40000000-0000-0000-0000-000000000003",
     "winner_to":"finals:W2-1","winner_to_side":"away","loser_to":"toilet-bowl:W1-1","loser_to_side":"away"},
    {"key":"finals:W2-1","bracket":"finals","part":"winners","round":2,"position":1},
    {"key":"toilet-bowl:W1-1","bracket":"toilet-bowl","part":"winners","round":1,"position":1}
  ]') = 4, 'save_brackets builds both brackets');
select pg_temp.check((select sets = 3 and format = 'best_of' from matches where bracket_key = 'finals:W1-1'), 'Finals games are best of 3');
select pg_temp.check((select sets = 1 from matches where bracket_key = 'toilet-bowl:W1-1'), 'Toilet Bowl games are best of 1');

select save_match_result(id, '[{"home":25,"away":20},{"home":25,"away":20}]') from matches where bracket_key = 'finals:W1-1';
select save_match_result(id, '[{"home":20,"away":25},{"home":25,"away":20},{"home":10,"away":15}]') from matches where bracket_key = 'finals:W1-2';
select pg_temp.check((select home_team_id = '40000000-0000-0000-0000-000000000001' and away_team_id = '40000000-0000-0000-0000-000000000003'
  from matches where bracket_key = 'finals:W2-1'), 'semifinal winners move on to the final');
select pg_temp.check((select home_team_id = '40000000-0000-0000-0000-000000000004' and away_team_id = '40000000-0000-0000-0000-000000000002'
  from matches where bracket_key = 'toilet-bowl:W1-1'), 'semifinal losers drop into the Toilet Bowl');

select pg_temp.expect_error($$select save_match_result(id, '[{"home":25,"away":20},{"home":25,"away":20},{"home":25,"away":20}]')
  from matches where bracket_key = 'finals:W2-1'$$, '%already won%');

-- Correcting a semifinal before the final is played moves the teams again
select save_match_result(id, '[{"home":25,"away":20},{"home":25,"away":20}]') from matches where bracket_key = 'finals:W1-2';
select pg_temp.check((select away_team_id = '40000000-0000-0000-0000-000000000002' from matches where bracket_key = 'finals:W2-1'),
  'a corrected semifinal sends the new winner on');

-- …but not once the final has a score
select save_match_result(id, '[{"home":25,"away":20}]') from matches where bracket_key = 'finals:W2-1';
select pg_temp.expect_error($$select save_match_result(id, '[{"home":20,"away":25},{"home":20,"away":25}]')
  from matches where bracket_key = 'finals:W1-2'$$, '%next playoff game already has a score%');
select pg_temp.expect_error($$select save_brackets('30000000-0000-0000-0000-000000000001', '[]', '[]')$$, '%already have scores%');
reset role;

-- ---------------------------------------------------------------------------
-- Grand final reset: played only when the losers-side team wins the first final
-- ---------------------------------------------------------------------------
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
delete from match_sets where match_id in (select id from matches where bracket_id is not null);
reset role;
update matches set result_status = 'none', status = 'scheduled' where bracket_id is not null; -- clear scores as the owner
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select save_brackets('30000000-0000-0000-0000-000000000001',
  '[{"key":"finals","name":"Finals","kind":"double","best_of":1,"grand_final_reset":true}]',
  '[
    {"key":"finals:F1","bracket":"finals","part":"final","round":1,"position":1,
     "home_team_id":"40000000-0000-0000-0000-000000000001","away_team_id":"40000000-0000-0000-0000-000000000002",
     "winner_to":"finals:F2","winner_to_side":"home","loser_to":"finals:F2","loser_to_side":"away"},
    {"key":"finals:F2","bracket":"finals","part":"final","round":2,"position":1,"if_necessary":true}
  ]');
select pg_temp.check((select status = 'postponed' from matches where bracket_key = 'finals:F2'), 'the reset final waits');
select save_match_result(id, '[{"home":15,"away":25}]') from matches where bracket_key = 'finals:F1';
select pg_temp.check((select status = 'scheduled' and home_team_id = '40000000-0000-0000-0000-000000000002'
  from matches where bracket_key = 'finals:F2'), 'the reset final is on when the losers-side team wins');
select save_match_result(id, '[{"home":25,"away":15}]') from matches where bracket_key = 'finals:F1';
select pg_temp.check((select status = 'postponed' from matches where bracket_key = 'finals:F2'), 'and off again when the result is corrected');
reset role;

-- ---------------------------------------------------------------------------
-- Ref assignments: one rule per level
-- ---------------------------------------------------------------------------
insert into players (id, org_id, slug, first_name) values ('50000000-0000-0000-0000-000000000009', 'a0000000-0000-0000-0000-000000000001', 'riley', 'Riley');
insert into officials (id, org_id, player_id) values ('60000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000009');
insert into league_officials (league_id, official_id) select league_id, '60000000-0000-0000-0000-000000000001' from events where id = '30000000-0000-0000-0000-000000000001';
insert into ref_assignments (event_id, official_id) values ('30000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001');
select pg_temp.expect_error($$insert into ref_assignments (event_id, official_id)
  values ('30000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001')$$, '%duplicate key%');

-- Team requests are private to admins
insert into team_requests (event_id, team_id, kind, note)
  values ('30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', 'early', 'Night class');
select pg_temp.act('anon');
select pg_temp.check((select count(*) from team_requests) = 0, 'the public can''t see team requests');
reset role;
insert into team_conflicts (event_id, team_a, team_b, note)
  values ('30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000002', 'Same coach');
select pg_temp.expect_error($$insert into team_conflicts (event_id, team_a, team_b) values ('30000000-0000-0000-0000-000000000001',
  '40000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000001')$$, '%check constraint%');
select pg_temp.act('anon');
select pg_temp.check((select count(*) from team_conflicts) = 0, 'the public can''t see teams kept apart');
reset role;

-- Access-check helpers aren't in the public API (they live in private, where the rules still reach them)
select pg_temp.check(to_regprocedure('public.league_visible(uuid)') is null and to_regprocedure('private.league_visible(uuid)') is not null,
  'access-check helpers are out of the public API');

select 'schema tests passed' as result;
rollback;
