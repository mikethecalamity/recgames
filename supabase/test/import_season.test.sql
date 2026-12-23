-- Season import: who may run it, that a failure leaves nothing behind, and that results land with their totals.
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
  ('00000000-0000-0000-0000-00000000000a', 'org@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'league@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'stranger@example.com');
insert into organizations (id, slug, name) values
  ('a0000000-0000-0000-0000-000000000001', 'sandbar', 'Sandbar Volleyball'),
  ('a0000000-0000-0000-0000-000000000002', 'dunes', 'Dunes Sports');
insert into leagues (id, org_id, is_main, slug, name, timezone) values
  ('10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', true, 'sandbar', 'Sandbar Volleyball', 'America/New_York');
insert into org_admins (org_id, user_id, role) values ('a0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner');
insert into league_admins values ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'owner');
insert into venues (id, org_id, name) values ('b0000000-0000-0000-0000-000000000009', 'a0000000-0000-0000-0000-000000000002', 'Elsewhere');

create function pg_temp.lg() returns uuid language sql as $$ select '10000000-0000-0000-0000-000000000001'::uuid $$;
-- A season with one played, one forfeited and one future night
create function pg_temp.season(p_slug text, p_year int) returns jsonb language sql as $$ select format('{
  "name":"Winter","slug":"%1$s","starts_on":"%2$s-01-05","ends_on":"%2$s-01-12","weekdays":[%3$s],"weeks":2,"format":"fixed","sets":3,
  "nights":[{"plays_on":"%2$s-01-05","blackout":false},{"plays_on":"%2$s-01-12","blackout":false}],
  "slots":[{"weekday":null,"times":["19:00","20:15"]}],
  "venues":[{"key":"v","id":null,"name":"Northside Gym","address":""}],
  "courts":[{"key":"c","venue":"v","id":null,"name":"Court 1"}],
  "places":[{"weekday":null,"venues":["v"],"courts":["c"]}],
  "teams":[{"name":"Net Gains","division":"A","players":[{"player_id":null,"first_name":"Maya","last_name":"Okafor","captain":true}]},
           {"name":"Spike Lee","division":"A","players":[]}],
  "games":[
    {"date":"%2$s-01-05","time":"19:00","court":"c","home":"Net Gains","away":"Spike Lee","status":"final",
     "sets":[{"home":25,"away":20},{"home":18,"away":25},{"home":25,"away":19}]},
    {"date":"%2$s-01-05","time":"20:15","court":"c","home":"Spike Lee","away":"Net Gains","status":"forfeit","sets":[],"forfeit_winner":"home"},
    {"date":"%2$s-01-12","time":"19:00","court":"c","home":"Net Gains","away":"Spike Lee","status":"scheduled","sets":[]}]}',
  p_slug, p_year, extract(dow from make_date(p_year, 1, 5))::int)::jsonb $$;

-- Who may
select pg_temp.act('anon');
select pg_temp.expect_error($$select import_season(pg_temp.lg(), pg_temp.season('x', 2020))$$, '%permission denied%');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_error($$select import_season(pg_temp.lg(), pg_temp.season('x', 2020))$$, '%Only league admins%');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_error($$select import_season(pg_temp.lg(), pg_temp.season('x', 2020))$$, '%Only organization admins%');
reset role;

-- A bad last game, or another organization's venue, leaves nothing behind
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_error($$select import_season(pg_temp.lg(), jsonb_set(pg_temp.season('x', 2020), '{games,2,away}', '"Nobody"'))$$,
  '%isn''t in the season%');
select pg_temp.expect_error($$select import_season(pg_temp.lg(),
  jsonb_set(pg_temp.season('x', 2020), '{venues,0,id}', '"b0000000-0000-0000-0000-000000000009"'))$$, '%from this organization%');
select pg_temp.expect_error($$select import_season(pg_temp.lg(),
  jsonb_set(pg_temp.season('x', 2020), '{games,0,sets}', '[{"home":25,"away":20}]'))$$, '%doesn''t finish%');
reset role;
select pg_temp.check((select count(*) = 0 from seasons) and (select count(*) = 0 from teams) and (select count(*) = 0 from players)
  and (select count(*) = 0 from courts) and (select count(*) = 1 from venues), 'a failed import leaves nothing');

-- Caps the app never sends past
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_error($$select import_season(pg_temp.lg(), jsonb_set(pg_temp.season('x', 2020), '{slots}',
  '[{"weekday":1,"times":["19:00"]},{"weekday":1,"times":["20:00"]}]'))$$, '%listed twice%');
select pg_temp.expect_error($$select import_season(pg_temp.lg(), jsonb_set(pg_temp.season('x', 2020), '{slots,0,times}',
  (select jsonb_agg('19:00'::text) from generate_series(1, 49))))$$, '%too big%');
select pg_temp.expect_error($$select import_season(pg_temp.lg(), jsonb_set(pg_temp.season('x', 2020), '{teams,0,players,0,first_name}',
  to_jsonb(repeat('x', 81))))$$, '%too big%');
reset role;
-- The league's sponsors, which a season keeps once it's in Past seasons
insert into sponsors (org_id, season_id, name, logo_path)
  values ('a0000000-0000-0000-0000-000000000001', null, 'Corner Cafe', 'a0000000-0000-0000-0000-000000000001/sponsor-0123abcd.png');

-- A finished season: private, archived, results confirmed with their totals
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select import_season(pg_temp.lg(), pg_temp.season('winter-2020', 2020));
reset role;
select pg_temp.check((select is_private and archived_at is not null from seasons where slug = 'winter-2020'), 'private and in Past seasons');
select pg_temp.check((select home_sets = 2 and away_sets = 1 and home_points = 68 and away_points = 64 and result_status = 'confirmed'
    and status = 'final' and winner_team_id = home_team_id and division_id is not null and round = 1 and slot_id is not null
    and starts_at = '2020-01-06 00:00+00'
  from matches m where home_team_id = (select id from teams where name = 'Net Gains') and status = 'final'), 'the played match');
select pg_temp.check((select home_sets = 3 and away_sets = 0 and home_points = 0 and winner_team_id = home_team_id
  from matches where status = 'forfeit'), 'the forfeit');
select pg_temp.check((select count(*) = 1 from matches where status = 'scheduled' and result_status = 'none' and round = 2), 'the future game');
select pg_temp.check((select not bool_or(exhibition) from matches), 'every game counts unless the file says so');

-- An exhibition: that game and no other
savepoint exhibition;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select import_season(pg_temp.lg(), jsonb_set(jsonb_set(jsonb_set(pg_temp.season('winter-2021', 2021),
  '{courts,0,id}', to_jsonb((select id from courts where name = 'Court 1'))),
  '{venues,0,id}', to_jsonb((select id from venues where name = 'Northside Gym'))),
  '{games,1,exhibition}', 'true'));
select pg_temp.check((select array_agg(m.status::text) = '{forfeit}' from matches m join events e on e.id = m.event_id
  join seasons s on s.id = e.season_id where s.slug = 'winter-2021' and m.exhibition), 'the exhibition is marked');
-- An admin marks one later; a stranger can't
update matches set exhibition = true where status = 'scheduled';
select pg_temp.check((select bool_and(exhibition) from matches where status = 'scheduled'), 'an admin marks a game');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c');
update matches set exhibition = false;
reset role;
select pg_temp.check((select bool_or(exhibition) from matches), 'a stranger changes nothing');
rollback to savepoint exhibition;

-- An import that starts from another season takes its rules; the file keeps its own format and dates
savepoint start_from;
update events set tiebreakers = '{point_diff}', standings_columns = '{played}', scorecard_lead = 30, sets_per_match = 5, weekdays = '{5}';
create function pg_temp.import_from(p_from uuid) returns uuid language sql as $$
  select import_season_from(pg_temp.lg(), jsonb_set(jsonb_set(pg_temp.season('winter-2021', 2021),
    '{courts,0,id}', to_jsonb((select id from courts where name = 'Court 1'))),
    '{venues,0,id}', to_jsonb((select id from venues where name = 'Northside Gym'))), p_from, '[]') $$;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_error($$select pg_temp.import_from(null)$$, '%Only league admins%');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_error($$select pg_temp.import_from(gen_random_uuid())$$, '%isn''t in one of your leagues%');
select pg_temp.check(not exists (select 1 from seasons where slug = 'winter-2021'), 'and nothing is imported');
select pg_temp.import_from((select id from seasons where slug = 'winter-2020'));
select pg_temp.check((select (tiebreakers, standings_columns, scorecard_lead, playoffs) = ('{point_diff}'::text[], '{played}'::text[], 30, '[]'::jsonb)
    and sets_per_match = 3 and weekdays <> '{5}'
  from events e join seasons s on s.id = e.season_id where s.slug = 'winter-2021'), 'the other season''s rules, the file''s format');
reset role;
rollback to savepoint start_from;
select pg_temp.check((select count(*) = 3 from match_sets), 'sets saved');
select pg_temp.check((select sponsors_mode = 'own' from seasons where slug = 'winter-2020')
  and (select count(*) = 1 from sponsors s join seasons y on y.id = s.season_id where y.slug = 'winter-2020' and s.name = 'Corner Cafe'),
  'the past season keeps its sponsors');
select pg_temp.check((select count(*) = 1 from activity_log), 'one log line');

-- A league admin imports a current one using the venue that's there now
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000b');
select import_season(pg_temp.lg(), jsonb_set(jsonb_set(pg_temp.season('winter-2090', 2090),
  '{venues,0,id}', to_jsonb((select id from venues where name = 'Northside Gym'))),
  '{courts,0,id}', to_jsonb((select id from courts where name = 'Court 1'))));
select pg_temp.expect_error($$select import_season(pg_temp.lg(), jsonb_set(jsonb_set(pg_temp.season('winter-2090', 2090),
  '{venues,0,id}', to_jsonb((select id from venues where name = 'Northside Gym'))),
  '{courts,0,id}', to_jsonb((select id from courts where name = 'Court 1'))))$$, '%already%');
reset role;
select pg_temp.check((select archived_at is null and sponsors_mode = 'league' from seasons where slug = 'winter-2090'), 'a current season stays active');

rollback;
