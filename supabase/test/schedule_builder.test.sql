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

-- An exhibition: marked on a new game, kept when the save says nothing, and taken off when it says so
savepoint exhibitions;
select pg_temp.save(pg_temp.games('{"exhibition":true}'));
select pg_temp.check((select count(*) filter (where exhibition) = 1 and count(*) = 2 from matches), 'one new exhibition');
create function pg_temp.again(p_extra jsonb) returns int language sql as $$
  select pg_temp.save(jsonb_build_array((pg_temp.games() -> 0) || p_extra
    || jsonb_build_object('id', (select id from matches where court_id is not null)), pg_temp.games() -> 1))
$$;
select pg_temp.again('{}');
select pg_temp.check((select exhibition from matches where court_id is not null), 'still an exhibition');
select pg_temp.again('{"exhibition":false}');
select pg_temp.check((select not exhibition from matches where court_id is not null), 'a regular game again');
rollback to exhibitions;

-- A game sent with its id is that game: note, format and sets stay, wherever it moves and whichever side is home
update matches set note = 'Bring the net', sets = 2 where home_team_id = '40000000-0000-0000-0000-000000000001';
create temp table before as select id, home_team_id from matches;
grant select on before to authenticated;
create function pg_temp.id(p_home text) returns text language sql as $$
  select id::text from before where home_team_id = ('40000000-0000-0000-0000-00000000000' || p_home)::uuid
$$;
-- the first flipped and moved an hour, the second as it was
create function pg_temp.kept() returns jsonb language sql as $$
  select jsonb_build_array(
    g -> 0 || jsonb_build_object('id', pg_temp.id('1'), 'starts_at', '2027-01-06T01:00:00Z',
      'home_team_id', g -> 0 -> 'away_team_id', 'away_team_id', g -> 0 -> 'home_team_id'),
    g -> 1 || jsonb_build_object('id', pg_temp.id('3')))
  from (select pg_temp.games() as g) x
$$;
select pg_temp.save(pg_temp.kept(), 1);
select pg_temp.check((select count(*) = 2 from matches m join before b on b.id = m.id), 'games sent with their ids keep them');
select pg_temp.check((select note = 'Bring the net' and sets = 2 and starts_at = '2027-01-06T01:00:00Z'
  and home_team_id = '40000000-0000-0000-0000-000000000002' from matches where id = pg_temp.id('1')::uuid), 'and what was set on them');
select pg_temp.expect_error($$select pg_temp.save(jsonb_build_array(pg_temp.kept() -> 0, pg_temp.kept() -> 0))$$, '%one of this season''s%');
select pg_temp.expect_error($$select pg_temp.save(pg_temp.games('{"id":"99999999-0000-0000-0000-000000000000"}'))$$, '%one of this season''s%');
-- No id: a new game; an id not sent: deleted
select pg_temp.save(jsonb_build_array(pg_temp.games() -> 0, pg_temp.kept() -> 1));
select pg_temp.check((select count(*) = 1 from matches m join before b on b.id = m.id) and (select count(*) = 2 from matches),
  'only the id that was sent survives');

-- A fixed season may hold a shorter match, never a longer one
select pg_temp.expect_error($$select pg_temp.save(pg_temp.games('{"sets":0}'))$$, '%format doesn''t fit%');
select pg_temp.save(pg_temp.games('{"sets":1}'));
select pg_temp.check((select sets = 1 from matches where court_id is not null), 'a shorter match is stored');

-- A park with games can't be taken off the season
select pg_temp.expect_error($$select set_event_venues('30000000-0000-0000-0000-000000000001',
  array['b0000000-0000-0000-0000-000000000002']::uuid[], array['c0000000-0000-0000-0000-000000000001']::uuid[])$$,
  '1 game is scheduled at a venue you removed.');

-- A court's game has no venue of its own; another organization's venue is never accepted
update matches set venue_id = 'b0000000-0000-0000-0000-000000000001' where court_id is not null;
select pg_temp.check((select count(*) = 0 from matches where court_id is not null and venue_id is not null), 'the court decides the venue');
select pg_temp.expect_error($$update matches set venue_id = 'b0000000-0000-0000-0000-000000000009' where court_id is null$$,
  '%from this organization%');

-- Once there's a result the schedule stays
select save_match_result(id, '[{"home":25,"away":20}]') from matches where court_id is not null;
select pg_temp.expect_error($$select pg_temp.save(pg_temp.games())$$, 'A game got a result%');
select pg_temp.check((select count(*) = 1 from match_sets), 'the score is still there');

-- ...but the games around it can change, when the caller knows which have one
create temp table played as select id from matches where court_id is not null;
grant select on played to authenticated;
create function pg_temp.rest(p jsonb, p_played uuid[] default null) returns int language sql as $$
  select save_schedule('30000000-0000-0000-0000-000000000001', p, null, coalesce(p_played, (select array_agg(id) from played)))
$$;
select pg_temp.rest(jsonb_build_array(pg_temp.games('{"starts_at":"2027-01-06T01:00:00Z"}') -> 0));
select pg_temp.check((select count(*) = 1 from match_sets) and (select count(*) = 2 from matches)
  and (select count(*) = 1 from matches m join played p on p.id = m.id where m.court_id is not null and m.status = 'final'),
  'the played game stays as it was and the others are replaced');
select pg_temp.expect_error($$select pg_temp.rest((select jsonb_build_array(pg_temp.games() -> 0 || jsonb_build_object('id', id)) from played))$$,
  '%with a result can''t be changed%');
select pg_temp.expect_error($$select save_schedule('30000000-0000-0000-0000-000000000001', pg_temp.games(), null, null)$$, 'A game got a result%');
select pg_temp.expect_error($$select pg_temp.rest(pg_temp.games(), array_append((select array_agg(id) from played),
  (select id from matches where status = 'scheduled')))$$, 'A game got a result%');

-- Imports with matches that ran out of time, one of them tied
create function pg_temp.short(p_slug text, p_sets int, p_played int, p_scores jsonb) returns uuid language sql as $$
  select import_season('10000000-0000-0000-0000-000000000001', jsonb_build_object(
    'name', p_slug, 'slug', p_slug, 'starts_on', '2020-06-02', 'ends_on', '2020-06-02', 'weekdays', '[2]'::jsonb, 'weeks', 1,
    'format', 'fixed', 'sets', p_sets, 'nights', '[{"plays_on":"2020-06-02","blackout":false}]'::jsonb,
    'slots', '[{"weekday":null,"times":["18:00"]}]'::jsonb, 'venues', '[]'::jsonb, 'courts', '[]'::jsonb, 'places', '[]'::jsonb,
    'teams', '[{"name":"Otters","players":[]},{"name":"Herons","players":[]}]'::jsonb,
    'games', jsonb_build_array(jsonb_build_object('date', '2020-06-02', 'time', '18:00', 'court', null, 'home', 'Otters',
      'away', 'Herons', 'status', 'final', 'sets_played', p_played, 'sets', p_scores))))
$$;
select pg_temp.short('two-of-three', 3, 2, '[{"home":25,"away":20},{"home":20,"away":25}]');
select pg_temp.short('four-of-five', 5, 4, '[{"home":25,"away":20},{"home":20,"away":25},{"home":25,"away":20},{"home":20,"away":25}]');
select pg_temp.check((select count(*) = 2 from matches m join events e on e.id = m.event_id join seasons s on s.id = e.season_id
  where s.slug in ('two-of-three', 'four-of-five') and m.status = 'final' and m.winner_team_id is null
    and m.sets = case s.slug when 'two-of-three' then 2 else 4 end and m.home_sets = m.away_sets), 'short matches import as ties');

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
