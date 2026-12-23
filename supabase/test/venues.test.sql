-- Venues belong to the organization; leagues pick defaults; seasons override. Rolled back at the end.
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
  ('00000000-0000-0000-0000-00000000000a', 'orgowner@example.com', now()),
  ('00000000-0000-0000-0000-00000000000b', 'stranger@example.com', now()),
  ('00000000-0000-0000-0000-00000000000c', 'leagueadmin@example.com', now()),
  ('00000000-0000-0000-0000-00000000000d', 'otherorg@example.com', now());

select pg_temp.act('service_role');
select create_organization('Harbor Rec', 'harbor', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a');
select create_organization('Pine Hall', 'pine', '00000000-0000-0000-0000-00000000000d', '00000000-0000-0000-0000-00000000000d');
update organizations set multiple_leagues = true where slug = 'harbor';
select create_league((select id from organizations where slug = 'harbor'), 'Kids', 'kids');
reset role;
insert into league_admins (league_id, user_id, role) select id, '00000000-0000-0000-0000-00000000000c', 'owner' from leagues
  where slug = 'kids' and org_id = (select id from organizations where slug = 'harbor');

-- The organization's owner makes venues
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a', 'orgowner@example.com');
select save_venue((select id from organizations where slug = 'harbor'), null, 'Lakeside Gym', '1 Lake Rd', null,
  '[{"name":"Court 1"},{"name":"Court 2"}]');
select save_venue((select id from organizations where slug = 'harbor'), null, 'Oak Park', null, 'No courts', '[]');
select pg_temp.check((select count(*) from courts) = 2, 'the gym has two courts, the park none');
select pg_temp.check(pg_temp.fails($q$select save_venue((select id from organizations where slug = 'harbor'), null, 'Dupe', null, null, '[{"name":"A"},{"name":"a"}]')$q$),
  'courts need their own names');
select pg_temp.check(pg_temp.fails($q$select save_venue((select id from organizations where slug = 'pine'), null, 'Nope', null, null, '[]')$q$),
  'an org owner can''t add venues to another organization');
select pg_temp.check(pg_temp.fails($q$select save_venue((select id from organizations where slug = 'pine'), (select id from venues where name = 'Lakeside Gym'), 'Mine now', null, null, '[]')$q$),
  'an org owner can''t take over a venue through another organization');
reset role;

-- Venues are public info while the organization is; strangers and league admins can't change them
select pg_temp.act('anon');
select pg_temp.check((select count(*) from venues) = 2 and (select count(*) from courts) = 2, 'the public sees a public organization''s venues');
select pg_temp.check(pg_temp.fails($q$select save_venue((select id from organizations where slug = 'harbor'), null, 'Anon', null, null, '[]')$q$), 'the public can''t add a venue');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c', 'leagueadmin@example.com');
select pg_temp.check(pg_temp.fails($q$select save_venue((select id from organizations where slug = 'harbor'), null, 'Sneaky', null, null, '[]')$q$),
  'a league admin can''t add org venues');
update venues set name = 'Renamed' where name = 'Lakeside Gym';
delete from venues where name = 'Oak Park';
select pg_temp.check((select count(*) from venues where name in ('Lakeside Gym', 'Oak Park')) = 2, 'a league admin can''t rename or delete org venues');
-- ... but can pick the league's defaults, from the organization's venues only
select set_league_venues((select id from leagues where slug = 'kids' and org_id = (select id from organizations where slug = 'harbor')),
  array[(select id from venues where name = 'Lakeside Gym'), (select id from venues where name = 'Oak Park')]);
select pg_temp.check((select count(*) from league_venues) = 2, 'a league admin picks default venues');
select pg_temp.check(pg_temp.fails($q$select set_league_venues((select id from leagues where slug = 'harbor'), array[(select id from venues where name = 'Oak Park')])$q$),
  'a league admin can''t set another league''s venues');
select create_season((select id from leagues where slug = 'kids' and org_id = (select id from organizations where slug = 'harbor')), 'Spring', 'spring', '2027-01-05', '2027-01-26');
select pg_temp.check((select count(*) from event_venues) = 2 and (select count(*) from event_courts) = 2, 'a new season starts from the league''s venues and their courts');
reset role;

-- Another organization's venue can't be used
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000d', 'otherorg@example.com');
select save_venue((select id from organizations where slug = 'pine'), null, 'Pine Court', null, null, '[{"name":"Main"}]');
select pg_temp.check((select count(*) from venues) = 3, 'the other organization sees its own and the public ones');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c', 'leagueadmin@example.com');
select pg_temp.check(pg_temp.fails($q$select set_league_venues((select id from leagues where slug = 'kids' and org_id = (select id from organizations where slug = 'harbor')), array[(select id from venues where name = 'Pine Court')])$q$),
  'a league can''t default to another organization''s venue');
select pg_temp.check(pg_temp.fails($q$select set_event_venues((select id from events where name = 'Spring'), array[(select id from venues where name = 'Pine Court')], array[]::uuid[])$q$),
  'a season can''t use another organization''s venue');
select pg_temp.check(pg_temp.denied($q$insert into event_courts (event_id, court_id) select (select id from events where name = 'Spring'), id from courts where name = 'Main'$q$),
  'a season can''t use another organization''s court');

-- Season dates, slots and venues by the league's admin
select save_event_slots((select id from events where name = 'Spring'), '[{"starts_at":"19:00","label":"Early"},{"starts_at":"20:15"}]');
select pg_temp.check((select count(*) from event_slots) = 2, 'slots saved');
select save_event_nights((select id from events where name = 'Spring'), '2027-01-05', '2027-01-26', 7,
  '[{"plays_on":"2027-01-05"},{"plays_on":"2027-01-12","blackout":true},{"plays_on":"2027-01-19"},{"plays_on":"2027-01-26"}]');
select pg_temp.check((select count(*) from event_days where is_blackout) = 1 and (select count(*) from event_days) = 4, 'nights saved with a blackout');
reset role;
-- A night with a game can't be dropped or blacked out
insert into event_days (event_id, plays_on, is_playoffs) select id, '2027-02-02', true from events where name = 'Spring';
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c', 'leagueadmin@example.com');
select save_event_nights((select id from events where name = 'Spring'), '2027-01-05', '2027-01-12', 7, '[{"plays_on":"2027-01-05"},{"plays_on":"2027-01-12"}]');
select pg_temp.check((select count(*) from event_days) = 3, 'dropping nights keeps the playoff night');
reset role;
-- (a season with games on a night: checked by the function reading matches.day_id)

-- One weekday's own times and courts. Thursday (4) is Jan 7; Tuesday (2) is Jan 5. A game sits on each, 19:00, court 1.
insert into event_days (event_id, plays_on) select id, '2027-01-07' from events where name = 'Spring';
create temp table day_ids on commit drop as select e.id as event,
  (select id from venues where name = 'Lakeside Gym') as gym, (select id from venues where name = 'Oak Park') as park,
  (select array_agg(c.id order by c.name) from courts c join venues v on v.id = c.venue_id where v.name = 'Lakeside Gym') as courts
  from events e where e.name = 'Spring';
grant select on day_ids to authenticated;
insert into matches (event_id, day_id, court_id, slot_id)
  select i.event, d.id, i.courts[1], s.id from day_ids i join event_days d on d.event_id = i.event and d.plays_on in ('2027-01-05', '2027-01-07')
    join event_slots s on s.event_id = i.event and s.starts_at = '19:00';
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c', 'leagueadmin@example.com');
select pg_temp.check(pg_temp.fails($q$select save_event_slots(event, '[{"starts_at":"18:00"}]', 4::smallint) from day_ids$q$),
  'a day can''t drop the time its games are at');
select save_event_slots(event, '[{"starts_at":"18:00"},{"starts_at":"19:00"}]', 4::smallint) from day_ids;
select pg_temp.check((select array_agg(starts_at::text order by starts_at) from event_slots where weekday = 4) = '{18:00:00,19:00:00}'
  and (select array_agg(starts_at::text order by starts_at) from event_slots where weekday is null) = '{19:00:00,20:15:00}',
  'Thursday gets its own times and the season keeps its own');
select pg_temp.check((select s.weekday from matches m join event_days d on d.id = m.day_id join event_slots s on s.id = m.slot_id where d.plays_on = '2027-01-07') = 4
  and (select s.weekday is null from matches m join event_days d on d.id = m.day_id join event_slots s on s.id = m.slot_id where d.plays_on = '2027-01-05'),
  'Thursday''s game moves to Thursday''s slot, Tuesday''s stays');
select pg_temp.check(pg_temp.fails($q$select save_event_slots(event, '[{"starts_at":"20:15"}]') from day_ids$q$), 'the season can''t drop a time Tuesday''s game is at');
select save_event_slots(event, '[]', 4::smallint) from day_ids;
select save_event_slots(event, '[{"starts_at":"18:30","was":"19:00"},{"starts_at":"20:15","was":"20:15"}]', 4::smallint) from day_ids;
select pg_temp.check((select s.starts_at = '18:30' and s.weekday = 4 from matches m join event_days d on d.id = m.day_id join event_slots s on s.id = m.slot_id where d.plays_on = '2027-01-07')
  and (select s.starts_at = '19:00' and s.weekday is null from matches m join event_days d on d.id = m.day_id join event_slots s on s.id = m.slot_id where d.plays_on = '2027-01-05'),
  'a day''s first own times take its games along, not the other days');
select save_event_slots(event, '[{"starts_at":"19:00","was":"18:30"},{"starts_at":"20:15"}]', 4::smallint) from day_ids;
select save_event_slots(event, '[]', 4::smallint) from day_ids;
select pg_temp.check((select count(*) from event_slots) = 2 and (select count(*) from matches m join event_slots s on s.id = m.slot_id where s.starts_at = '19:00') = 2,
  'back to the season''s times: no day rows left, and no game lost its slot');
-- A slot's new time takes its games along, except one with a result
reset role;
update matches m set starts_at = (d.plays_on + time '19:00') at time zone l.timezone, result_status = case when d.plays_on = '2027-01-05' then 'confirmed' else 'none' end::result_status
  from event_days d, events e, leagues l where d.id = m.day_id and e.id = m.event_id and l.id = e.league_id;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c', 'leagueadmin@example.com');
select save_event_slots(event, '[{"starts_at":"18:15","was":"19:00","label":"Early"},{"starts_at":"20:15","was":"20:15"}]') from day_ids;
select pg_temp.check((select array_agg(d.plays_on || ' ' || (m.starts_at at time zone l.timezone)::time || ' ' || s.starts_at order by d.plays_on)
  from matches m join event_days d on d.id = m.day_id join event_slots s on s.id = m.slot_id join events e on e.id = m.event_id join leagues l on l.id = e.league_id)
  = '{"2027-01-05 19:00:00 18:15:00","2027-01-07 18:15:00 18:15:00"}', 'the games move with their slot; a played one keeps its time');
select pg_temp.check((select count(*) from event_slots) = 2, 'and no slot is added');
select save_event_slots(event, '[{"starts_at":"20:15","was":"18:15"},{"starts_at":"18:15","was":"20:15"}]') from day_ids;
select pg_temp.check((select array_agg(s.starts_at order by s.starts_at) from event_slots s) = '{18:15,20:15}'
  and (select (m.starts_at at time zone l.timezone)::time = '20:15' from matches m join event_days d on d.id = m.day_id join events e on e.id = m.event_id join leagues l on l.id = e.league_id where d.plays_on = '2027-01-07'), 'two slots trade times, games and all');
select save_event_slots(event, '[{"starts_at":"18:15","was":"20:15"}]') from day_ids;
select pg_temp.check((select count(*) = 1 from event_slots) and (select count(*) = 2 from matches m join event_slots s on s.id = m.slot_id where s.starts_at = '18:15'), 'a slot takes a removed one''s time');
select save_event_slots(event, '[{"starts_at":"18:15"},{"starts_at":"20:15"}]') from day_ids;
select pg_temp.check(pg_temp.fails($q$select save_event_slots(event, '[{"starts_at":"18:15","was":"20:15"}]') from day_ids$q$), 'but not while games are in it');
select save_event_slots(event, '[{"starts_at":"19:00","was":"18:15"},{"starts_at":"20:15","was":"20:15"}]') from day_ids;
reset role;
update matches set result_status = 'none';
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c', 'leagueadmin@example.com');
select pg_temp.check(pg_temp.fails($q$select set_event_venues(event, array[park], '{}', 4::smallint) from day_ids$q$), 'a day can''t drop the court its game is on');
select set_event_venues(event, array[gym], courts[1:1], 4::smallint) from day_ids;
select pg_temp.check((select count(*) from event_courts where weekday = 4) = 1 and (select count(*) from event_courts where weekday is null) = 2,
  'Thursday gets its own courts and the season keeps its own');
select set_event_venues(event, '{}', '{}', 4::smallint) from day_ids;
select pg_temp.check((select count(*) from event_courts where weekday = 4) + (select count(*) from event_venues where weekday = 4) = 0, 'back to the season''s courts');
reset role;
-- Tuesday's game gone: the season may drop court 1 only while Thursday has it on its own list
delete from matches where day_id = (select id from event_days where plays_on = '2027-01-05');
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c', 'leagueadmin@example.com');
select pg_temp.check(pg_temp.fails($q$select set_event_venues(event, array[gym], courts[2:2]) from day_ids$q$), 'Thursday follows the season, so its court can''t go');
select set_event_venues(event, array[gym], courts[1:1], 4::smallint) from day_ids;
select set_event_venues(event, array[gym], courts[2:2]) from day_ids;
select pg_temp.check((select count(*) from event_courts where weekday is null) = 1, 'with its own courts, Thursday doesn''t hold back the season''s');
select pg_temp.check(pg_temp.fails($q$select set_event_venues(event, '{}', '{}', 4::smallint) from day_ids$q$), 'Thursday can''t go back to courts its game isn''t on');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000d', 'otherorg@example.com');
select pg_temp.check(pg_temp.fails($q$select save_event_slots((select id from events where name = 'Spring'), '[]', 4::smallint)$q$), 'another organization''s admin can''t change a day''s times');
reset role;
delete from matches where event_id = (select event from day_ids);
delete from event_courts where weekday is not null; delete from event_venues where weekday is not null;
insert into event_venues (event_id, venue_id) select event, park from day_ids;

-- Season overrides: league admins only
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c', 'leagueadmin@example.com');
update events set score_entry = '{captains,players}' where name = 'Spring';
select pg_temp.check((select score_entry from events where name = 'Spring') = '{captains,players}', 'a league admin overrides the season');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000d', 'otherorg@example.com');
update events set score_entry = '{refs}' where name = 'Spring';
reset role;
select pg_temp.check((select score_entry from events where name = 'Spring') = '{captains,players}', 'another organization''s admin can''t override it');
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000d', 'otherorg@example.com');
select pg_temp.check(pg_temp.fails($q$select save_event_slots((select id from events where name = 'Spring'), '[]')$q$), 'another organization''s admin can''t change slots');
reset role;

-- A venue a season uses can't be deleted
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a', 'orgowner@example.com');
select pg_temp.check(pg_temp.fails($q$delete from venues where name = 'Oak Park'$q$), 'a venue a season uses can''t be deleted');
select pg_temp.check(pg_temp.fails($q$select save_venue((select id from organizations where slug = 'harbor'), (select id from venues where name = 'Lakeside Gym'), 'Lakeside Gym', null, null, '[{"name":"Court 1"}]')$q$),
  'a court a season uses can''t be removed');
reset role;

rollback;
