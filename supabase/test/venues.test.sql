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

-- Season overrides: league admins only
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c', 'leagueadmin@example.com');
update events set scorecard_mode = 'players' where name = 'Spring';
select pg_temp.check((select scorecard_mode from events where name = 'Spring') = 'players', 'a league admin overrides the season');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000d', 'otherorg@example.com');
update events set scorecard_mode = 'ref' where name = 'Spring';
reset role;
select pg_temp.check((select scorecard_mode from events where name = 'Spring') = 'players', 'another organization''s admin can''t override it');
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
