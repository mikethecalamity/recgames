-- Playoff setup: who may save and fill them, the viaReset hand-off and the rule that results freeze the structure.
-- Rolled back at the end. Made-up names only.
begin;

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

insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a', 'admin@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'stranger@example.com');
insert into organizations (id, slug, name) values ('a0000000-0000-0000-0000-000000000001', 'sandbar', 'Sandbar Volleyball');
insert into leagues (id, org_id, is_main, slug, name) values ('10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', true, 'sandbar', 'Sandbar Volleyball');
insert into league_admins values ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner');
insert into seasons (id, league_id, slug, name) values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '2027-spring', 'Spring 2027');
insert into events (id, league_id, season_id, name)
  values ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Spring 2027');
insert into teams (id, season_id, name) values
  ('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Otters'),
  ('40000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', 'Herons'),
  ('40000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000001', 'Badgers');
-- Another season's team can't be used here
insert into seasons (id, league_id, slug, name) values ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '2027-fall', 'Fall 2027');
insert into teams (id, season_id, name) values ('40000000-0000-0000-0000-000000000009', '20000000-0000-0000-0000-000000000002', 'Foxes');

create function pg_temp.ev() returns uuid language sql as $$ select '30000000-0000-0000-0000-000000000001'::uuid $$;
-- Toilet Bowl (double, reset on, seeds 2 and 3) feeds the Finals' second seat through its reset game
create function pg_temp.brackets() returns jsonb language sql as $$ select '[{"key":"toilet-bowl","name":"Toilet Bowl","kind":"double","best_of":1,"grand_final_reset":true},{"key":"finals","name":"Finals","kind":"single","best_of":3}]'::jsonb $$;
create function pg_temp.matches() returns jsonb language sql as $$ select '[
  {"key":"toilet-bowl:F1","bracket":"toilet-bowl","part":"final","round":1,"position":1,"format":"best_of","sets":1,
   "home_source":{"kind":"seed","seed":2},"away_source":{"kind":"seed","seed":3},
   "winner_to":"toilet-bowl:F2","winner_to_side":"home","loser_to":"toilet-bowl:F2","loser_to_side":"away",
   "plays_on":"2027-04-20","time":"18:00"},
  {"key":"toilet-bowl:F2","bracket":"toilet-bowl","part":"final","round":2,"position":1,"if_necessary":true,"format":"best_of","sets":1,
   "winner_to":"finals:W1-1","winner_to_side":"away","plays_on":"2027-04-20","time":"18:30"},
  {"key":"finals:W1-1","bracket":"finals","part":"winners","round":1,"position":1,"format":"best_of","sets":3,
   "home_source":{"kind":"seed","seed":1},"plays_on":"2027-04-27","time":"18:00"}
]'::jsonb $$;

-- Strangers, the public and other roles can't save or fill
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_error($$select save_season_playoffs(pg_temp.ev(), '[]', pg_temp.brackets(), pg_temp.matches())$$, '%Only league admins%');
select pg_temp.expect_error($$select fill_playoff_seeds(pg_temp.ev(), '{"all":[]}')$$, '%Only league admins%');
select pg_temp.expect_error($$select clear_playoff_seeds(pg_temp.ev(), (select id from brackets limit 1))$$, '%Only league admins%');
update leagues set playoffs = '[{"x":1}]' where id = '10000000-0000-0000-0000-000000000001';
reset role;
select pg_temp.check((select playoffs = '[]' from leagues), 'a stranger can''t change the league''s playoffs');
select pg_temp.act('anon');
select pg_temp.expect_error($$select save_season_playoffs(pg_temp.ev(), '[]', pg_temp.brackets(), pg_temp.matches())$$, '%permission denied%');
select pg_temp.expect_error($$select clear_playoff_seeds(pg_temp.ev(), pg_temp.ev())$$, '%permission denied%');
reset role;

-- A league admin saves the league's template and the season's structure
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
update leagues set playoffs = '[{"key":"finals"}]' where id = '10000000-0000-0000-0000-000000000001';
select pg_temp.check((select jsonb_array_length(playoffs) = 1 from leagues), 'a league admin saves the league''s playoffs');
select pg_temp.expect_error($$select save_season_playoffs(pg_temp.ev(), null, '[{"key":"x","name":"X","kind":"single","best_of":1}]',
  '[{"key":"x:W1-1","bracket":"x","part":"winners","round":1,"position":1,"home_team_id":"40000000-0000-0000-0000-000000000009"}]')$$,
  '%isn''t in this season%');
select pg_temp.check(save_season_playoffs(pg_temp.ev(), null, pg_temp.brackets(), pg_temp.matches()) = 3, 'the structure is saved');
select pg_temp.check((select count(*) = 2 and bool_and(is_playoffs) from event_days), 'the playoff nights are created');
select pg_temp.check((select count(*) = 3 and count(day_id) = 3 and count(starts_at) = 3 from matches), 'every game has a night and a time');
select pg_temp.check((select starts_at = '2027-04-20 22:00+00' from matches where bracket_key = 'toilet-bowl:F1'), 'times are in the league''s time zone');
select pg_temp.check((select status = 'postponed' from matches where bracket_key = 'toilet-bowl:F2'), 'the reset game waits');
select pg_temp.check((select status = 'setup' from events), 'setting up brackets doesn''t start the playoffs');
-- Saving again replaces, and a night nobody uses any more goes away
select save_season_playoffs(pg_temp.ev(), '[]', '[]', '[]');
select pg_temp.check((select count(*) = 0 from matches) and (select count(*) = 0 from event_days), 'saving an empty setup clears it');
select save_season_playoffs(pg_temp.ev(), '[]', pg_temp.brackets(), pg_temp.matches());

-- The season ends on its last night, playoffs included, and goes back when they do
create function pg_temp.ends() returns date language sql as $$ select ends_on from seasons where id = '20000000-0000-0000-0000-000000000001' $$;
select pg_temp.check(pg_temp.ends() is null, 'a season without dates gets none');
select save_event_nights(pg_temp.ev(), '2027-04-06', '2027-04-13', 7, '[{"plays_on":"2027-04-06"},{"plays_on":"2027-04-13"}]');
select pg_temp.check(pg_temp.ends() = '2027-04-27', 'saving the regular dates keeps the playoffs in');
update seasons set name = 'Spring 2027', ends_on = '2027-04-13' where id = '20000000-0000-0000-0000-000000000001';
select pg_temp.check(pg_temp.ends() = '2027-04-27', 'so does an old settings page');
select save_season_playoffs(pg_temp.ev(), '[]', '[]', '[]');
select pg_temp.check(pg_temp.ends() = '2027-04-13', 'without playoffs it ends on the last regular night');
select save_season_playoffs(pg_temp.ev(), '[]', pg_temp.brackets(), pg_temp.matches());
select pg_temp.check(pg_temp.ends() = '2027-04-27', 'dating the playoffs moves the end');
select change_night(pg_temp.ev(), schedule_version, jsonb_build_array(jsonb_build_object('id', d.id, 'from', '2027-04-27', 'to', '2027-05-04')), false, 0, null)
  from events e join event_days d on d.event_id = e.id and d.plays_on = '2027-04-27' where e.id = pg_temp.ev();
select pg_temp.check(pg_temp.ends() = '2027-05-04', 'moving a playoff night moves it too');

-- Moving a game by hand: it keeps its place when the playoffs are saved again, until it's reset
create function pg_temp.mv(p_key text, p_day text, p_time text, p_moved boolean default true, p_court text default null) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('id', id, 'plays_on', p_day, 'time', p_time, 'court_id', p_court, 'moved', p_moved))
  from matches where bracket_key = p_key $$;
create function pg_temp.at(p_key text) returns text language sql as $$
  select to_char(m.starts_at at time zone 'America/New_York', 'MM-DD HH24:MI') || ' ' || to_char(d.plays_on, 'MM-DD') || ' ' || m.moved
  from matches m join event_days d on d.id = m.day_id where m.bracket_key = p_key $$;
select save_season_playoffs(pg_temp.ev(), '[]', pg_temp.brackets(), pg_temp.matches());
select pg_temp.expect_error($$select move_playoff_games(pg_temp.ev(), pg_temp.mv('toilet-bowl:F2', '2027-05-01', '18:00'))$$, '%before one its teams come from%');
select pg_temp.expect_error($$select move_playoff_games(pg_temp.ev(), pg_temp.mv('toilet-bowl:F1', '2027-04-20', '18:30'))$$, '%before one its teams come from%');
-- On a date with regular games, after the last of them
savepoint same_day;
reset role;
insert into matches (event_id, day_id, starts_at, exhibition)
  select pg_temp.ev(), d.id, ('2027-04-13 ' || t.at || ' America/New_York')::timestamptz, t.at = '22:00' from event_days d, (values ('18:00'), ('19:00'), ('22:00')) t(at)
  where d.plays_on = '2027-04-13' and not d.is_playoffs;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_error($$select move_playoff_games(pg_temp.ev(), pg_temp.mv('toilet-bowl:F1', '2027-04-13', '19:00'))$$, '%after the last regular-season game%');
select pg_temp.check(move_playoff_games(pg_temp.ev(), pg_temp.mv('toilet-bowl:F1', '2027-04-13', '20:00')) = 1, 'an exhibition doesn''t count');
select pg_temp.check((select count(*) = 2 and count(*) filter (where is_playoffs) = 1 from event_days where plays_on = '2027-04-13')
  and (select d.is_playoffs from matches m join event_days d on d.id = m.day_id where m.bracket_key = 'toilet-bowl:F1'), 'one date, a regular night and a playoff night');
select save_event_nights(pg_temp.ev(), '2027-04-06', '2027-04-13', 7, '[{"plays_on":"2027-04-06"},{"plays_on":"2027-04-13"}]');
select pg_temp.check((select count(*) = 2 from event_days where plays_on = '2027-04-13'), 'saving the dates leaves both');
-- Both go back a week together
select change_night(pg_temp.ev(), e.schedule_version, (select jsonb_agg(jsonb_build_object('id', d.id, 'from', d.plays_on, 'to', d.plays_on + 2)) from event_days d where d.plays_on = '2027-04-13'), true, 2, null)
  from events e where e.id = pg_temp.ev();
select pg_temp.check((select count(*) = 2 and count(distinct d.id) = 2 from event_days d join matches m on m.day_id = d.id where d.plays_on = '2027-04-15' and not m.exhibition and (m.bracket_key is not null or m.starts_at = '2027-04-15 18:00 America/New_York'))
  and (select count(*) = 1 and bool_and(is_blackout) from event_days where plays_on = '2027-04-13'), 'moved together; the old date is skipped once');
select save_season_playoffs(pg_temp.ev(), '[]', '[]', '[]');
select pg_temp.expect_error($$select save_season_playoffs(pg_temp.ev(), '[]', '[{"key":"x","name":"X","kind":"single","best_of":1}]',
  '[{"key":"x:W1-1","bracket":"x","part":"winners","round":1,"position":1,"plays_on":"2027-04-15","time":"18:30"}]')$$, '%after the last regular-season game%');
rollback to same_day;
-- A regular night moved off a date the playoffs share leaves it skipped, and the playoffs can still be saved there
savepoint shared;
reset role;
insert into matches (event_id, day_id, starts_at) select pg_temp.ev(), d.id, '2027-04-13 18:00 America/New_York' from event_days d where d.plays_on = '2027-04-13' and not d.is_playoffs;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select pg_temp.check(move_playoff_games(pg_temp.ev(), pg_temp.mv('toilet-bowl:F1', '2027-04-13', '20:00')) = 1, 'shared');
select change_night(pg_temp.ev(), e.schedule_version, (select jsonb_agg(jsonb_build_object('id', d.id, 'from', d.plays_on, 'to', '2027-04-14')) from event_days d where d.plays_on = '2027-04-13' and not d.is_playoffs), false, 0, null)
  from events e where e.id = pg_temp.ev();
select pg_temp.check((select string_agg(is_playoffs || ':' || is_blackout, ' ' order by is_playoffs) from event_days where plays_on = '2027-04-13') = 'false:true true:false', 'skipped beside the playoffs');
-- That regular night is now after F1: other playoff games can still be moved, F1 only to after it
select pg_temp.check(move_playoff_games(pg_temp.ev(), pg_temp.mv('toilet-bowl:F2', '2027-04-22', '18:00')) = 1, 'one early game doesn''t hold the others');
select pg_temp.expect_error($$select move_playoff_games(pg_temp.ev(), pg_temp.mv('toilet-bowl:F1', '2027-04-13', '21:00'))$$, '%after the last regular-season game%');
select pg_temp.check(move_playoff_games(pg_temp.ev(), pg_temp.mv('toilet-bowl:F1', '2027-04-14', '20:00')) = 1, 'and it moves after');
rollback to shared;
select pg_temp.expect_error($$select move_playoff_games(pg_temp.ev(), pg_temp.mv('toilet-bowl:F1', '2027-04-19', null))$$, '%Pick a date and a time%');
select pg_temp.expect_error($$select move_playoff_games(pg_temp.ev(), pg_temp.mv('toilet-bowl:F1', '2027-04-19', '18:00', true, '30000000-0000-0000-0000-000000000001'))$$,
  '%isn''t one of this season%');
reset role;
insert into venues (id, org_id, name) values ('50000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Riverside Park');
insert into courts (id, venue_id, name) values ('51000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'Court 1');
insert into event_venues (event_id, venue_id) values (pg_temp.ev(), '50000000-0000-0000-0000-000000000001');
insert into event_courts (event_id, court_id) values (pg_temp.ev(), '51000000-0000-0000-0000-000000000001');
insert into matches (event_id, bracket_id, bracket_key, court_id, starts_at)
  select pg_temp.ev(), id, 'other', '51000000-0000-0000-0000-000000000001', '2027-05-02 18:00 America/New_York' from brackets where key = 'finals';
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_error($$select move_playoff_games(pg_temp.ev(), pg_temp.mv('finals:W1-1', '2027-05-02', '18:00', true, '51000000-0000-0000-0000-000000000001'))$$,
  '%at that venue then%');
reset role;
delete from matches where bracket_key = 'other';
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select pg_temp.check(move_playoff_games(pg_temp.ev(), pg_temp.mv('finals:W1-1', '2027-05-01', '19:15')) = 1
  and pg_temp.at('finals:W1-1') = '05-01 19:15 05-01 true', 'a game moves to a new date and time');
select pg_temp.check(not exists (select 1 from event_days where plays_on = '2027-04-27') and pg_temp.ends() = '2027-05-01',
  'the night it left goes, and the season ends on the new one');
select save_season_playoffs(pg_temp.ev(), '[]', pg_temp.brackets(), pg_temp.matches());
select pg_temp.check(pg_temp.at('finals:W1-1') = '05-01 19:15 05-01 true' and pg_temp.at('toilet-bowl:F1') = '04-20 18:00 04-20 false',
  'saving the playoffs again keeps a moved game where it is');
select pg_temp.check(not exists (select 1 from event_days where plays_on = '2027-04-27'), 'and leaves no empty night');
select pg_temp.expect_error($$select save_season_playoffs(pg_temp.ev(), '[]', null, '[]')$$, '%Bad playoffs%');
reset role;
update seasons set archived_at = now() where id = '20000000-0000-0000-0000-000000000001';
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_error($$select save_season_playoffs(pg_temp.ev(), '[]', '[]', '[]')$$, '%Unarchive%');
select pg_temp.expect_error($$select move_playoff_games(pg_temp.ev(), pg_temp.mv('finals:W1-1', '2027-04-27', '18:00', false))$$, '%Unarchive%');
reset role;
update seasons set archived_at = null where id = '20000000-0000-0000-0000-000000000001';
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select move_playoff_games(pg_temp.ev(), pg_temp.mv('finals:W1-1', '2027-04-27', '18:00', false));
select pg_temp.check(pg_temp.at('finals:W1-1') = '04-27 18:00 04-27 false', 'a reset puts it back');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_error($$select move_playoff_games(pg_temp.ev(), '[{"id":"30000000-0000-0000-0000-000000000001","plays_on":"2027-04-21","time":"18:00"}]')$$, '%Only league admins%');
reset role;
select pg_temp.act('anon');
select pg_temp.expect_error($$select move_playoff_games(pg_temp.ev(), '[]')$$, '%permission denied%');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');

-- Fill seeds: only this season's teams
select pg_temp.expect_error($$select fill_playoff_seeds(pg_temp.ev(), '{"all":["40000000-0000-0000-0000-000000000009"]}')$$, '%isn''t in this season%');
select pg_temp.check(fill_playoff_seeds(pg_temp.ev(), '{"all":["40000000-0000-0000-0000-000000000001","40000000-0000-0000-0000-000000000002","40000000-0000-0000-0000-000000000003"]}') = 2,
  'two seed slots are filled (the bracket-result slot waits)');
select pg_temp.check((select home_team_id = '40000000-0000-0000-0000-000000000002' and away_team_id = '40000000-0000-0000-0000-000000000003'
  from matches where bracket_key = 'toilet-bowl:F1'), 'seeds 2 and 3 go into the toilet bowl');
select pg_temp.check((select home_team_id = '40000000-0000-0000-0000-000000000001' and away_team_id is null from matches where bracket_key = 'finals:W1-1'),
  'seed 1 is in the finals; the toilet bowl winner is still open');
select pg_temp.check((select status = 'playoffs' from events), 'filling seeds starts the playoffs');

-- One bracket at a time: clearing goes back to the placeholders, and only this season's brackets can be touched
create function pg_temp.br(p_key text) returns uuid language sql as $$ select id from brackets where key = p_key $$;
select pg_temp.check(clear_playoff_seeds(pg_temp.ev(), pg_temp.br('toilet-bowl')) = 1, 'one game is cleared');
select pg_temp.check((select home_team_id is null and away_team_id is null from matches where bracket_key = 'toilet-bowl:F1')
  and (select home_team_id is not null from matches where bracket_key = 'finals:W1-1'), 'only that bracket goes back to its placeholders');
select pg_temp.check(clear_playoff_seeds(pg_temp.ev(), pg_temp.br('finals')) = 1 and fill_playoff_seeds(pg_temp.ev(),
  '{"all":["40000000-0000-0000-0000-000000000001","40000000-0000-0000-0000-000000000002","40000000-0000-0000-0000-000000000003"]}', pg_temp.br('toilet-bowl')) = 1,
  'one bracket is filled');
select pg_temp.check((select home_team_id is null from matches where bracket_key = 'finals:W1-1'), 'the other bracket is left alone');
select fill_playoff_seeds(pg_temp.ev(),
  '{"all":["40000000-0000-0000-0000-000000000001","40000000-0000-0000-0000-000000000002","40000000-0000-0000-0000-000000000003"]}', pg_temp.br('finals'));
-- A seed that names a division takes that division's list, on each side of the game by itself
reset role;
create temp table was as select id, home_source, away_source from matches where bracket_key = 'toilet-bowl:F1';
update matches set home_source = '{"kind":"seed","seed":1,"division":1}', away_source = '{"kind":"seed","seed":1,"division":0}' where bracket_key = 'toilet-bowl:F1';
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select fill_playoff_seeds(pg_temp.ev(), '{"all":[],"divisions":[["40000000-0000-0000-0000-000000000003"],["40000000-0000-0000-0000-000000000001","40000000-0000-0000-0000-000000000002"]]}', pg_temp.br('toilet-bowl'));
select pg_temp.check((select home_team_id = '40000000-0000-0000-0000-000000000001' and away_team_id = '40000000-0000-0000-0000-000000000003'
  from matches where bracket_key = 'toilet-bowl:F1'), 'each side comes from its own division');
select pg_temp.expect_error($$select fill_playoff_seeds(pg_temp.ev(), '{"all":[],"divisions":[["40000000-0000-0000-0000-000000000009"]]}')$$, '%isn''t in this season%');
reset role;
update matches m set home_source = was.home_source, away_source = was.away_source from was where was.id = m.id;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select fill_playoff_seeds(pg_temp.ev(),
  '{"all":["40000000-0000-0000-0000-000000000001","40000000-0000-0000-0000-000000000002","40000000-0000-0000-0000-000000000003"]}', pg_temp.br('toilet-bowl'));
select pg_temp.expect_error($$select clear_playoff_seeds(pg_temp.ev(), '30000000-0000-0000-0000-000000000009')$$, '%isn''t in this season%');
select pg_temp.expect_error($$select fill_playoff_seeds(pg_temp.ev(), '{"all":[]}', '30000000-0000-0000-0000-000000000009')$$, '%isn''t in this season%');

-- The first final is won by the winners-side team: the reset isn't needed, so the finals take that champion
select save_match_result(id, '[{"home":25,"away":20}]') from matches where bracket_key = 'toilet-bowl:F1';
select pg_temp.check((select away_team_id = '40000000-0000-0000-0000-000000000002' from matches where bracket_key = 'finals:W1-1'),
  'with no reset needed the toilet bowl winner takes the finals seat');
-- Corrected so the losers-side team wins: the reset is on and the seat waits
select save_match_result(id, '[{"home":20,"away":25}]') from matches where bracket_key = 'toilet-bowl:F1';
select pg_temp.check((select away_team_id is null from matches where bracket_key = 'finals:W1-1')
  and (select status = 'scheduled' from matches where bracket_key = 'toilet-bowl:F2'), 'a needed reset holds the seat');
select save_match_result(id, '[{"home":25,"away":20}]') from matches where bracket_key = 'toilet-bowl:F2';
select pg_temp.check((select away_team_id = '40000000-0000-0000-0000-000000000003' from matches where bracket_key = 'finals:W1-1'),
  'the reset game''s winner takes the seat');

-- A scored bracket's seeds are locked both ways, and a team another bracket sent stays when the finals are cleared
select pg_temp.expect_error($$select clear_playoff_seeds(pg_temp.ev(), pg_temp.br('toilet-bowl'))$$, '%already has scores%');
select pg_temp.expect_error($$select fill_playoff_seeds(pg_temp.ev(), '{"all":[]}', pg_temp.br('toilet-bowl'))$$, '%already has scores%');
select clear_playoff_seeds(pg_temp.ev(), pg_temp.br('finals'));
select pg_temp.check((select home_team_id is null and away_team_id = '40000000-0000-0000-0000-000000000003' from matches where bracket_key = 'finals:W1-1'),
  'clearing the finals keeps the toilet bowl winner');

-- Results freeze the structure
select pg_temp.expect_error($$select move_playoff_games(pg_temp.ev(), pg_temp.mv('toilet-bowl:F1', '2027-04-19', '18:00'))$$, '%with a score%');
select pg_temp.expect_error($$select save_season_playoffs(pg_temp.ev(), '[]', '[]', '[]')$$, '%already have scores%');

-- A score locks only its own bracket: the finals can be filled again, the toilet bowl and its winner's seat stay put
select pg_temp.check(fill_playoff_seeds(pg_temp.ev(), '{"all":["40000000-0000-0000-0000-000000000002","40000000-0000-0000-0000-000000000001","40000000-0000-0000-0000-000000000003"]}') = 1,
  'only the bracket without scores is filled');
select pg_temp.check((select home_team_id = '40000000-0000-0000-0000-000000000002' and away_team_id = '40000000-0000-0000-0000-000000000003'
  from matches where bracket_key = 'toilet-bowl:F1'), 'the scored bracket keeps its teams');
select pg_temp.check((select home_team_id = '40000000-0000-0000-0000-000000000002' and away_team_id = '40000000-0000-0000-0000-000000000003'
  from matches where bracket_key = 'finals:W1-1'), 'the finals take the new seed 1 and keep the toilet bowl winner');
select save_match_result(id, '[{"home":25,"away":20},{"home":25,"away":20}]') from matches where bracket_key = 'finals:W1-1';
select pg_temp.expect_error($$select fill_playoff_seeds(pg_temp.ev(), '{"all":[]}')$$, '%already has scores%');
reset role;

-- Brackets follow the season's visibility, and the public sees no contact info through them
update seasons set is_private = true where id = '20000000-0000-0000-0000-000000000001';
select pg_temp.act('anon');
select pg_temp.check((select count(*) = 0 from brackets) and (select count(*) = 0 from matches), 'a private season''s brackets are hidden');
reset role;
update seasons set is_private = false where id = '20000000-0000-0000-0000-000000000001';
select pg_temp.act('anon');
select pg_temp.check((select count(*) = 2 from brackets) and (select count(*) = 3 from matches), 'a public season''s brackets are readable');
reset role;

select 'playoffs tests passed' as result;
rollback;
