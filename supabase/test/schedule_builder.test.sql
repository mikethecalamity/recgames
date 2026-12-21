-- Saving a schedule: ids kept, every id checked, refused after a result or a newer save, and games at parks.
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
create function pg_temp.expect_error(p_sql text, p_like text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm not like p_like then raise exception 'Expected "%", got "%" from %', p_like, sqlerrm, p_sql; end if;
    return;
  end;
  raise exception 'Expected "%", but it worked: %', p_like, p_sql;
end;
$$;

insert into auth.users values ('00000000-0000-0000-0000-00000000000a', 'admin@example.com');
insert into organizations (id, slug, name) values
  ('a0000000-0000-0000-0000-000000000001', 'sandbar', 'Sandbar Volleyball'),
  ('a0000000-0000-0000-0000-000000000002', 'dunes', 'Dunes Sports');
insert into org_admins (org_id, user_id, role) values ('a0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner');
insert into leagues (id, org_id, is_main, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', true, 'sandbar', 'Sandbar'),
  ('10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000002', true, 'dunes', 'Dunes');
insert into venues (id, org_id, name) values
  ('b0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Oak Park'),
  ('b0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000001', 'Northside Gym'),
  ('b0000000-0000-0000-0000-000000000009', 'a0000000-0000-0000-0000-000000000002', 'Elsewhere');
insert into courts (id, venue_id, name) values
  ('c0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000002', 'Court 1'),
  ('c0000000-0000-0000-0000-000000000009', 'b0000000-0000-0000-0000-000000000009', 'Court 9');

-- One season in each league, with a night, a time, places and teams
insert into seasons (id, league_id, slug, name) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'one', 'One'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'two', 'Two');
insert into events (id, league_id, season_id, name) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'One'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', 'Two');
insert into event_days (id, event_id, plays_on) values
  ('d0000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '2027-01-05'),
  ('d0000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002', '2027-01-05');
insert into event_slots (id, event_id, starts_at) values
  ('e0000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '19:00'),
  ('e0000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002', '19:00');
insert into event_venues (event_id, venue_id) values
  ('30000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001'),
  ('30000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000002');
insert into event_courts (event_id, court_id) values ('30000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001');
insert into divisions (id, season_id, name) values ('f0000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', 'B');
insert into teams (id, season_id, name) values
  ('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Otters'),
  ('40000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', 'Herons'),
  ('40000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000001', 'Badgers'),
  ('40000000-0000-0000-0000-000000000009', '20000000-0000-0000-0000-000000000002', 'Foxes');

-- A game on the court and one at the park; p_extra overrides fields of the first
create function pg_temp.games(p_extra jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_array(
    jsonb_build_object('day_id', 'd0000000-0000-0000-0000-000000000001', 'round', 1,
      'slot_id', 'e0000000-0000-0000-0000-000000000001', 'court_id', 'c0000000-0000-0000-0000-000000000001',
      'starts_at', '2027-01-06T00:00:00Z', 'home_team_id', '40000000-0000-0000-0000-000000000001',
      'away_team_id', '40000000-0000-0000-0000-000000000002') || p_extra,
    jsonb_build_object('day_id', 'd0000000-0000-0000-0000-000000000001', 'round', 1,
      'slot_id', 'e0000000-0000-0000-0000-000000000001', 'venue_id', 'b0000000-0000-0000-0000-000000000001',
      'starts_at', '2027-01-06T00:00:00Z', 'home_team_id', '40000000-0000-0000-0000-000000000003',
      'away_team_id', '40000000-0000-0000-0000-000000000001'))
$$;
create function pg_temp.save(p jsonb, p_version int default null) returns int language sql as $$
  select save_schedule('30000000-0000-0000-0000-000000000001', p, p_version)
$$;

select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select pg_temp.check(pg_temp.save(pg_temp.games(), 0) = 2, 'saved');
select pg_temp.check((select schedule_version = 1 from events where id = '30000000-0000-0000-0000-000000000001'), 'the version goes up');
select pg_temp.check((select count(*) = 1 from matches where venue_id = 'b0000000-0000-0000-0000-000000000001' and court_id is null),
  'the park game names its park');
select pg_temp.expect_error($$select pg_temp.save(pg_temp.games(), 0)$$, 'Someone else changed the schedule');

-- Every id is checked against this season
select pg_temp.expect_error(format('select pg_temp.save(pg_temp.games(%L))', bad), want)
from (values
  ('{"day_id":"d0000000-0000-0000-0000-000000000002"}', '%isn''t this season%'),
  ('{"slot_id":"e0000000-0000-0000-0000-000000000002"}', '%isn''t this season%'),
  ('{"court_id":"c0000000-0000-0000-0000-000000000009"}', '%isn''t this season%'),
  ('{"court_id":null,"venue_id":"b0000000-0000-0000-0000-000000000009"}', '%isn''t this season%'),
  ('{"division_id":"f0000000-0000-0000-0000-000000000002"}', '%isn''t this season%'),
  ('{"home_team_id":"40000000-0000-0000-0000-000000000009"}', '%isn''t in this season%'),
  ('{"away_team_id":null}', '%two different teams%'),
  ('{"away_team_id":"40000000-0000-0000-0000-000000000001"}', '%two different teams%'),
  ('{"sets":9}', '%format doesn''t fit%')
) t(bad, want);

-- The same games again keep their ids, note, format and sets; a new time moves the game, a new matchup is a new game
update matches set note = 'Bring the net', sets = 5 where home_team_id = '40000000-0000-0000-0000-000000000001';
create temp table before as select id, home_team_id from matches;
select pg_temp.save(pg_temp.games('{"starts_at":"2027-01-06T01:00:00Z"}'), 1);
select pg_temp.check((select count(*) = 2 from matches m join before b on b.id = m.id), 'unchanged games keep their ids');
select pg_temp.check((select note = 'Bring the net' and sets = 5 and starts_at = '2027-01-06T01:00:00Z' from matches
  where home_team_id = '40000000-0000-0000-0000-000000000001'), 'and what was set on them, at the new time');
select pg_temp.save(pg_temp.games('{"away_team_id":"40000000-0000-0000-0000-000000000003"}'));
select pg_temp.check((select count(*) = 1 from matches m join before b on b.id = m.id) and (select count(*) = 2 from matches),
  'a changed matchup is a new game');

-- A court's game has no venue of its own; another organization's venue is never accepted
update matches set venue_id = 'b0000000-0000-0000-0000-000000000001' where court_id is not null;
select pg_temp.check((select count(*) = 0 from matches where court_id is not null and venue_id is not null), 'the court decides the venue');
select pg_temp.expect_error($$update matches set venue_id = 'b0000000-0000-0000-0000-000000000009' where court_id is null$$,
  '%from this organization%');

-- Once there's a result the schedule stays
select save_match_result(id, '[{"home":25,"away":20}]') from matches where court_id is not null;
select pg_temp.expect_error($$select pg_temp.save(pg_temp.games())$$, 'Games already have results');
select pg_temp.check((select count(*) = 1 from match_sets), 'the score is still there');

-- An imported game at a park keeps its venue
select import_season('10000000-0000-0000-0000-000000000001', '{
  "name":"Summer","slug":"summer","starts_on":"2027-06-01","ends_on":"2027-06-01","weekdays":[2],"weeks":1,"format":"fixed","sets":1,
  "nights":[{"plays_on":"2027-06-01","blackout":false}],
  "slots":[{"weekday":null,"times":["18:00"]}],
  "venues":[{"key":"p","id":"b0000000-0000-0000-0000-000000000001","name":"Oak Park","address":""}],
  "courts":[], "places":[{"weekday":null,"venues":["p"],"courts":[]}],
  "teams":[{"name":"Otters","players":[]},{"name":"Herons","players":[]}],
  "games":[{"date":"2027-06-01","time":"18:00","court":null,"venue":"p","home":"Otters","away":"Herons","status":"scheduled","sets":[]}]}');
select pg_temp.check((select m.venue_id = 'b0000000-0000-0000-0000-000000000001' from matches m join events e on e.id = m.event_id
  join seasons s on s.id = e.season_id where s.slug = 'summer'), 'the imported park game names its park');
reset role;
rollback;
