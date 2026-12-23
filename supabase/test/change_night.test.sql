-- Changing a whole night: moving, back a week, cancelling; and refs' links for any game. Rolled back at the end.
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
insert into auth.users values ('00000000-0000-0000-0000-00000000000b', 'other@example.com');
insert into organizations (id, slug, name) values ('a0000000-0000-0000-0000-000000000001', 'sandbar', 'Sandbar Volleyball');
insert into org_admins (org_id, user_id, role) values ('a0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner');
insert into leagues (id, org_id, is_main, slug, name, timezone, playoffs, score_entry) values
  ('10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', true, 'sandbar', 'Sandbar', 'America/New_York',
   '[{"key":"finals","schedule":{"dates":["2027-03-23","2027-03-30"],"startTime":"18:30","startTimes":["19:15","18:45"]}}]', '{refs,captains}');
insert into seasons (id, league_id, slug, name, starts_on, ends_on) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'one', 'One', '2027-03-02', '2027-03-16');
insert into events (id, league_id, season_id, name) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'One');
-- Three Tuesdays, the second just before the clocks go forward (Mar 14), then a playoff night
insert into event_days (id, event_id, plays_on, is_playoffs) values
  ('d0000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '2027-03-02', false),
  ('d0000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', '2027-03-09', false),
  ('d0000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000001', '2027-03-16', false),
  ('d0000000-0000-0000-0000-000000000004', '30000000-0000-0000-0000-000000000001', '2027-03-23', true);
insert into event_slots (id, event_id, weekday, starts_at) values
  ('e0000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', null, '19:00'),
  ('e0000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', 6, '19:00'),
  ('e0000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000001', 5, '10:00');
insert into teams (id, season_id, name) values
  ('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Otters'),
  ('40000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', 'Herons');
insert into matches (id, event_id, day_id, round, slot_id, starts_at, home_team_id, away_team_id)
  select ('70000000-0000-0000-0000-00000000000' || n)::uuid, '30000000-0000-0000-0000-000000000001', ('d0000000-0000-0000-0000-00000000000' || d)::uuid, d,
    'e0000000-0000-0000-0000-000000000001', (date '2027-03-02' + (d - 1) * 7 + time '19:00') at time zone 'America/New_York',
    '40000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000002'
  from (values (1, 1), (2, 2), (3, 2), (4, 3)) g(n, d);
insert into brackets (id, event_id, key, name) values ('80000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'finals', 'Finals');
insert into matches (id, event_id, day_id, starts_at, bracket_id, bracket_key, status, if_necessary) values
  ('70000000-0000-0000-0000-000000000005', '30000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000004',
   '2027-03-23 18:30 America/New_York', '80000000-0000-0000-0000-000000000001', 'a', 'scheduled', false),
  ('70000000-0000-0000-0000-000000000006', '30000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000004',
   '2027-03-23 19:30 America/New_York', '80000000-0000-0000-0000-000000000001', 'b', 'postponed', true);
insert into players (id, org_id, slug, first_name, last_name) values
  ('50000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'riley-ref', 'Riley', 'Ref'),
  ('50000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000001', 'cap-tain', 'Cap', 'Tain');
insert into team_players (season_id, team_id, player_id, is_captain) values
  ('20000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002', true);
insert into officials (id, org_id, player_id) values ('60000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001');
insert into league_officials (league_id, official_id) values ('10000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001');
insert into event_officials (event_id, official_id) values ('30000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001');
insert into ref_assignments (event_id, official_id, day_id) values
  ('30000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000002');

create function pg_temp.change(p_moves text, p_extra text default '') returns int language plpgsql as $$
declare
  n int;
begin
  execute format('select change_night(''30000000-0000-0000-0000-000000000001'', (select schedule_version from events), %L%s)', p_moves, p_extra) into n;
  return n;
end;
$$;
create function pg_temp.mv(p_id int, p_from text, p_to text) returns jsonb language sql as $$
  select jsonb_build_object('id', 'd0000000-0000-0000-0000-00000000000' || p_id, 'from', p_from, 'to', p_to);
$$;
-- The nights as "date:games", with "off" for a skipped date
create function pg_temp.nights() returns text language sql as $$
  select string_agg(to_char(plays_on, 'MMDD') || ':' || case when is_blackout then 'off' || case when moved then '+' else '' end
    else (select count(*) from matches m where m.day_id = d.id)::text end, ' ' order by plays_on) from event_days d;
$$;

-- Who may
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_error($q$select change_night('30000000-0000-0000-0000-000000000001', 0, '[]', false, 0, 'd0000000-0000-0000-0000-000000000002')$q$, 'Only league admins%');
reset role;
select pg_temp.act('anon');
select pg_temp.expect_error($q$select change_night('30000000-0000-0000-0000-000000000001', 0)$q$, '%permission denied%');
reset role;

select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_error($q$select change_night('30000000-0000-0000-0000-000000000001', 7, '[]', false, 0, 'd0000000-0000-0000-0000-000000000002')$q$, 'The schedule changed%');
select pg_temp.expect_error($q$select pg_temp.change('[]')$q$, 'Pick what%');
select pg_temp.expect_error($q$select pg_temp.change(jsonb_build_array(pg_temp.mv(2, '2027-03-08', '2027-03-20'))::text)$q$, 'The schedule changed%');
select pg_temp.expect_error($q$select pg_temp.change(jsonb_build_array(pg_temp.mv(2, '2027-03-09', '2027-03-16'))::text)$q$, 'There are already games on Mar 16');

-- Back a week, with the playoffs: the same local time after the clocks change, and the settings' dates follow
savepoint a;
select pg_temp.check(pg_temp.change(jsonb_build_array(pg_temp.mv(2, '2027-03-09', '2027-03-16'), pg_temp.mv(3, '2027-03-16', '2027-03-23'),
  pg_temp.mv(4, '2027-03-23', '2027-03-30'))::text, ', true, 7') = 5, 'five games moved');
select pg_temp.check(pg_temp.nights() = '0302:1 0309:off 0316:2 0323:1 0330:2', 'back a week: ' || pg_temp.nights());
select pg_temp.check((select starts_at = '2027-03-16 19:00 America/New_York'::timestamptz from matches where id = '70000000-0000-0000-0000-000000000002'), 'same time of day');
select pg_temp.check((select string_agg(status::text, ',' order by id) = 'scheduled,postponed' from matches where bracket_id is not null), 'an if-needed game still waits');
select pg_temp.check((select playoffs #> '{0,schedule,dates}' = '["2027-03-30","2027-04-06"]' from events), 'playoff dates follow');
select pg_temp.check((select playoffs #> '{0,schedule,startTimes}' = '["19:15","18:45"]' and playoffs #>> '{0,schedule,startTime}' = '18:30' from events),
  'with their own start times');
savepoint passing;
select change_night(e.id, e.schedule_version, jsonb_build_array(jsonb_build_object('id', d.id, 'from', d.plays_on, 'to', '2027-04-13')))
  from events e join event_days d on d.event_id = e.id and d.is_playoffs;
select pg_temp.check((select playoffs #> '{0,schedule,dates}' = '["2027-04-06","2027-04-13"]'
  and playoffs #> '{0,schedule,startTimes}' = '["18:45","19:15"]' from events), 'a start time stays with its date, whatever the order');
rollback to passing;
select pg_temp.check((select ends_on = '2027-03-30' from seasons), 'the season ends later, on its last playoff night');
select pg_temp.check((select d.plays_on = '2027-03-16' from ref_assignments a join event_days d on d.id = a.day_id), 'the ref goes along');
-- Saving the season's dates with that skipped week changes nothing
select save_event_nights('30000000-0000-0000-0000-000000000001', '2027-03-02', '2027-03-23', 7,
  '[{"plays_on":"2027-03-02"},{"plays_on":"2027-03-09","blackout":true},{"plays_on":"2027-03-16"},{"plays_on":"2027-03-23"}]');
select pg_temp.check(pg_temp.nights() = '0302:1 0309:off 0316:2 0323:1 0330:2', 'same nights');
rollback to a;

-- One night to a Saturday: it takes that day's own time slot, and saving the dates keeps it
savepoint a;
select pg_temp.change(jsonb_build_array(pg_temp.mv(2, '2027-03-09', '2027-03-13'))::text);
select pg_temp.check(pg_temp.nights() = '0302:1 0309:off+ 0313:2 0316:1 0323:2', 'one night: ' || pg_temp.nights());
select pg_temp.check((select bool_and(slot_id = 'e0000000-0000-0000-0000-000000000002') from matches m where day_id = 'd0000000-0000-0000-0000-000000000002'), 'Saturday''s slot');
select pg_temp.check((select playoffs is null from events), 'the playoffs stay the league''s');
select save_event_nights('30000000-0000-0000-0000-000000000001', '2027-03-02', '2027-03-16', 7,
  '[{"plays_on":"2027-03-02"},{"plays_on":"2027-03-09","blackout":true},{"plays_on":"2027-03-16"}]');
select pg_temp.check(pg_temp.nights() = '0302:1 0309:off+ 0313:2 0316:1 0323:2', 'a moved night stays');
rollback to a;
-- Fridays have their own times, and 7 PM isn't one
select pg_temp.expect_error($q$select pg_temp.change(jsonb_build_array(pg_temp.mv(2, '2027-03-09', '2027-03-12'))::text)$q$, 'Fridays have their own%');

-- Snowed out halfway: the played game stays, the postponed one gets the new date and the same ref
savepoint a;
select save_match_result('70000000-0000-0000-0000-000000000002', '[{"home":25,"away":20},{"home":25,"away":20},{"home":25,"away":20}]');
select save_match_result('70000000-0000-0000-0000-000000000003', null, 'postponed');
select pg_temp.check(pg_temp.change(jsonb_build_array(pg_temp.mv(2, '2027-03-09', '2027-03-20'))::text) = 1, 'one game left to move');
select pg_temp.check(pg_temp.nights() = '0302:1 0309:1 0316:1 0320:1 0323:2', 'split: ' || pg_temp.nights());
select pg_temp.check((select status = 'scheduled' and starts_at = '2027-03-20 19:00 America/New_York' from matches where id = '70000000-0000-0000-0000-000000000003'), 'back on');
select pg_temp.check((select count(*) = 2 from ref_assignments where day_id is not null), 'the ref does both');
rollback to a;

-- Cancelled: scored games stay, playoff nights can't be
savepoint a;
select save_match_result('70000000-0000-0000-0000-000000000002', '[{"home":25,"away":20},{"home":25,"away":20},{"home":25,"away":20}]');
select pg_temp.check(pg_temp.change('[]', ', false, 0, ''d0000000-0000-0000-0000-000000000002''') = 1, 'one cancelled');
select pg_temp.check((select string_agg(status::text, ',' order by id) = 'final,cancelled' from matches where day_id = 'd0000000-0000-0000-0000-000000000002'), 'statuses');
rollback to a;
select pg_temp.expect_error($q$select pg_temp.change('[]', ', false, 0, ''d0000000-0000-0000-0000-000000000004''')$q$, 'Only a regular%');
reset role;

-- A ref's link: any game of the season, also one a captain's save confirmed, but not one an admin saved last
select pg_temp.act('service_role');
insert into access_links (id, token, kind, event_id, official_id, plays_on) values ('90000000-0000-0000-0000-000000000001', 'ref-any-game-token-0000000',
  'ref', '30000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', '2027-03-09');
insert into access_links (id, token, kind, event_id, team_id, player_id, plays_on) values ('90000000-0000-0000-0000-000000000002', 'captain-one-night-token-00',
  'captain', '30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002', '2027-03-09');
create function pg_temp.save(p_match int, p_link int, p_status text, p_team text default null) returns matches language sql as $$
  select save_match_result(('70000000-0000-0000-0000-00000000000' || p_match)::uuid, '[{"home":25,"away":20},{"home":25,"away":20},{"home":25,"away":20}]',
    'final', null, p_status::result_status, p_team::uuid, ('90000000-0000-0000-0000-00000000000' || p_link)::uuid);
$$;
select pg_temp.save(1, 1, 'confirmed');
select pg_temp.expect_error($q$select pg_temp.save(1, 2, 'entered', '40000000-0000-0000-0000-000000000001')$q$, '%link isn''t working%');
select pg_temp.save(2, 2, 'entered', '40000000-0000-0000-0000-000000000001');
select pg_temp.save(2, 1, 'confirmed');
select pg_temp.save(2, 1, 'confirmed');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select save_match_result('70000000-0000-0000-0000-000000000004', '[{"home":25,"away":20},{"home":25,"away":20},{"home":25,"away":20}]');
reset role;
select pg_temp.act('service_role');
select pg_temp.expect_error($q$select pg_temp.save(4, 1, 'confirmed')$q$, 'An admin entered%');
reset role;
rollback;
