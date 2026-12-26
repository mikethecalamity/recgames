-- Referees: every function refuses another league's admin and another league's or organization's ids. Rolled back.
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
create function pg_temp.err(p_sql text, p_like text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'FAILED: no error from %', p_sql;
exception when others then
  if sqlerrm like 'FAILED:%' or sqlerrm not like p_like then raise; end if;
end;
$$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@example.com'),
  ('00000000-0000-0000-0000-0000000000a3', 'juniors@example.com'),
  ('00000000-0000-0000-0000-0000000000a4', 'otherorg@example.com');

select pg_temp.act('service_role');
select create_organization('Gull Rec', 'gull', '00000000-0000-0000-0000-0000000000a1', 'x');
select create_organization('Elm Club', 'elm', '00000000-0000-0000-0000-0000000000a4', 'x');
update organizations set multiple_leagues = true where slug = 'gull';
select create_league((select id from organizations where slug = 'gull'), 'Juniors', 'juniors');
reset role;
insert into league_admins (league_id, user_id, role) select id, '00000000-0000-0000-0000-0000000000a3', 'owner' from leagues where slug = 'juniors';
select pg_temp.act('service_role');
select create_season((select id from leagues where slug = 'gull'), 'Spring', 'spring', '2026-03-01', null);
select create_season((select id from leagues where slug = 'gull'), 'Fall', 'fall', '2026-09-01', null);
select create_season((select id from leagues where slug = 'juniors'), 'Kids', 'kids', '2026-09-01', null);
reset role;

create temp table ids as select
  (select id from leagues where slug = 'gull') as lg,
  (select id from leagues where slug = 'juniors') as jr,
  (select org_id from leagues where slug = 'gull') as org,
  (select id from organizations where slug = 'elm') as elm,
  (select e.id from events e join seasons s on s.id = e.season_id where s.slug = 'spring') as spring,
  (select e.id from events e join seasons s on s.id = e.season_id where s.slug = 'fall') as fall,
  (select e.id from events e join seasons s on s.id = e.season_id where s.slug = 'kids') as kids,
  '50000000-0000-0000-0000-000000000001'::uuid as ann,
  '50000000-0000-0000-0000-000000000002'::uuid as bo,
  '50000000-0000-0000-0000-000000000009'::uuid as elmer,
  '21000000-0000-0000-0000-000000000001'::uuid as c1,
  '21000000-0000-0000-0000-000000000002'::uuid as c2,
  '21000000-0000-0000-0000-000000000009'::uuid as elmcourt;
grant select on ids to anon, authenticated, service_role;

insert into players (id, org_id, slug, first_name, last_name) select ann, org, 'ann', 'Ann', 'Ref' from ids
  union all select bo, org, 'bo', 'Bo', 'Ref' from ids union all select elmer, elm, 'elmer', 'Elmer', 'Ref' from ids;
insert into venues (id, org_id, name) select '20000000-0000-0000-0000-000000000001'::uuid, org, 'Riverside Park' from ids
  union all select '20000000-0000-0000-0000-000000000009', elm, 'Elm Hall' from ids;
insert into courts (id, venue_id, name) select c1, '20000000-0000-0000-0000-000000000001'::uuid, 'Court 1' from ids
  union all select c2, '20000000-0000-0000-0000-000000000001', 'Court 2' from ids
  union all select elmcourt, '20000000-0000-0000-0000-000000000009', 'Court 9' from ids;
insert into event_courts (event_id, court_id) select spring, c1 from ids union all select spring, c2 from ids
  union all select fall, c1 from ids;
insert into event_days (id, event_id, plays_on) select '30000000-0000-0000-0000-000000000001'::uuid, fall, current_date - 7 from ids
  union all select '30000000-0000-0000-0000-000000000002', fall, current_date + 7 from ids
  union all select '30000000-0000-0000-0000-000000000009', spring, current_date + 7 from ids;
insert into matches (id, event_id, day_id, court_id, format, sets)
  select '70000000-0000-0000-0000-000000000001'::uuid, fall, '30000000-0000-0000-0000-000000000001'::uuid, c1, 'fixed'::set_format, 1 from ids
  union all select '70000000-0000-0000-0000-000000000002', fall, '30000000-0000-0000-0000-000000000002', c1, 'fixed'::set_format, 1 from ids
  union all select '70000000-0000-0000-0000-000000000009', spring, '30000000-0000-0000-0000-000000000009', c1, 'fixed'::set_format, 1 from ids;

-- add_ref: only this league's admins, only this organization's players, only this league's seasons
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a3');
select pg_temp.err(format('select add_ref(%L, %L)', lg, ann), '%Only league admins%') from ids;
select pg_temp.err(format('select add_ref(%L, %L, %L)', jr, ann, fall), '%Only league admins%') from ids;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a4');
select pg_temp.err(format('select add_ref(%L, %L)', lg, ann), '%Only league admins%') from ids;
select pg_temp.act('anon');
select pg_temp.err(format('select add_ref(%L, %L)', lg, ann), '%permission denied%') from ids;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a1');
select pg_temp.err(format('select add_ref(%L, %L)', lg, elmer), '%isn''t in this organization%') from ids;
select pg_temp.err(format('select add_ref(%L, %L, %L)', lg, ann, kids), '%isn''t in this league%') from ids;
select add_ref(lg, ann, spring) from ids;
select add_ref(lg, bo, spring) from ids;
reset role;
create temp table refs as select
  (select id from officials where player_id = (select ann from ids)) as ann,
  (select id from officials where player_id = (select bo from ids)) as bo;
insert into officials (id, org_id, player_id) select '60000000-0000-0000-0000-000000000009', elm, elmer from ids;
grant select on refs to anon, authenticated, service_role;

-- Nobody else reads the lists, and nobody writes them directly
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a3');
select pg_temp.check((select count(*) from league_officials) = 0, 'another league''s admin sees no refs');
select pg_temp.check((select count(*) from event_officials) = 0, 'another league''s admin sees no season refs');
select pg_temp.err(format('insert into league_officials values (%L, %L)', jr, refs.ann), '%row-level security%') from ids, refs;
select pg_temp.err(format('select add_season_ref(%L, %L)', kids, refs.ann), '%aren''t one of this league%') from ids, refs;
select pg_temp.err(format('select set_ref_active(%L, %L, false)', jr, refs.ann), '%aren''t one of this league%') from ids, refs;
select pg_temp.err(format('select set_ref_active(%L, %L, false)', lg, refs.ann), '%Only league admins%') from ids, refs;
select pg_temp.err(format('select set_ref(%L, %L)', spring, refs.ann), '%Only league admins%') from ids, refs;
select pg_temp.err(format('select remove_season_ref(%L, %L)', spring, refs.ann), '%Only league admins%') from ids, refs;
select pg_temp.err(format('select copy_refs(%L, %L)', kids, spring), '%isn''t in this league%') from ids;
select pg_temp.err(format('select copy_refs(%L, %L)', fall, spring), '%Only league admins%') from ids;

-- set_ref: every id belongs to the season
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a1');
select pg_temp.err(format('select set_ref(%L, %L)', spring, '60000000-0000-0000-0000-000000000009'), '%aren''t one of this season%') from ids;
select pg_temp.err(format('select set_ref(%L, %L)', fall, refs.ann), '%aren''t one of this season%') from ids, refs;
select pg_temp.err(format('select set_ref(%L, %L, p_court => %L)', spring, refs.ann, elmcourt), '%isn''t part of this season%') from ids, refs;
select pg_temp.err(format('select set_ref(%L, %L, p_day => %L)', spring, refs.ann, '30000000-0000-0000-0000-000000000001'), '%isn''t part%')
  from ids, refs;
select pg_temp.err(format('select set_ref(%L, %L, p_match => %L)', spring, refs.ann, '70000000-0000-0000-0000-000000000001'), '%isn''t part%')
  from ids, refs;
-- ...and so does a row written straight to the table
select pg_temp.err(format('insert into ref_assignments (event_id, official_id) values (%L, %L)', spring,
  '60000000-0000-0000-0000-000000000009'), '%aren''t one of this league%') from ids;

-- "Every game" and a court's ref sit side by side, so a game with no court keeps the every-game ref
select set_ref(spring, refs.ann) from ids, refs;
select set_ref(spring, refs.bo, p_court => c1) from ids, refs;
select set_ref(spring, null, p_court => c2) from ids;
select pg_temp.check((select official_id from ref_assignments, ids where event_id = spring and court_id is null and day_id is null
  and match_id is null) = (select ann from refs), 'every game stays');
select pg_temp.check((select count(*) from ref_assignments, ids where event_id = spring and court_id = c2 and official_id is null) = 1,
  'no ref on a court is a row');
select set_ref(spring, null, p_day => '30000000-0000-0000-0000-000000000009') from ids;

-- Copy: the list, every game and court 1 (fall doesn't use court 2), no swaps, and it says so
select pg_temp.check(copy_refs(fall, spring) = jsonb_build_object('refs', 2, 'inactive', 0, 'copied',
  jsonb_build_array(c1, '00000000-0000-0000-0000-000000000000'), 'unused', jsonb_build_array(c2), 'chosen', '[]'::jsonb), 'copy report')
  from ids;
select pg_temp.check((select count(*) from ref_assignments, ids where event_id = fall and day_id is not null) = 0, 'no swaps copied');
-- The past game had no ref when the first one was set, and still has none
select pg_temp.check((select count(*) from ref_assignments where match_id = '70000000-0000-0000-0000-000000000001'
  and official_id is null) = 1, 'past game pinned with no ref');
select set_ref(fall, null, p_court => c1) from ids;
select pg_temp.check((copy_refs(fall, spring) -> 'chosen') ? c1::text, 'no ref on a court is never overwritten') from ids;
select pg_temp.check((select official_id is null from ref_assignments, ids where event_id = fall and court_id = c1 and day_id is null),
  'still no ref on court 1');
select set_ref(fall, refs.bo, p_court => c1) from ids, refs;

-- A night swap, then a game that night is scored: changing the swap or removing its ref leaves that game alone.
-- Also a game that started a minute ago today, with no score.
reset role;
insert into event_days (id, event_id, plays_on) select '30000000-0000-0000-0000-000000000003'::uuid, fall, current_date + 1 from ids;
insert into matches (id, event_id, day_id, court_id, format, sets)
  select ('70000000-0000-0000-0000-00000000000' || n)::uuid, fall, '30000000-0000-0000-0000-000000000003'::uuid, c1,
    'fixed'::set_format, 1 from ids, generate_series(3, 5) n;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a1');
select set_ref(fall, refs.ann, p_day => '30000000-0000-0000-0000-000000000003') from ids, refs;
reset role;
update matches set result_status = 'confirmed', status = 'final' where id = '70000000-0000-0000-0000-000000000003';
update matches set starts_at = now() - interval '1 minute' where id = '70000000-0000-0000-0000-000000000004';
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a1');
select set_ref(fall, refs.bo, p_day => '30000000-0000-0000-0000-000000000003') from ids, refs;
select pg_temp.check((select count(*) from ref_assignments, refs where match_id in
  ('70000000-0000-0000-0000-000000000003', '70000000-0000-0000-0000-000000000004') and official_id = refs.ann) = 2,
  'the scored and the started game keep ann');
select remove_season_ref(fall, refs.ann) from ids, refs;
select pg_temp.check((select count(*) from ref_assignments, refs where match_id in
  ('70000000-0000-0000-0000-000000000003', '70000000-0000-0000-0000-000000000004') and official_id = refs.ann) = 2,
  'removing ann leaves them too');
select pg_temp.check((select count(*) from ref_assignments where match_id = '70000000-0000-0000-0000-000000000005') = 0,
  'the unplayed game is not pinned');

-- Tonight's games that started with no ref and no score get the one set now; one that has a score stays without
reset role;
insert into event_days (id, event_id, plays_on) select '30000000-0000-0000-0000-000000000006'::uuid, fall, (now() at time zone l.timezone)::date
  from ids join leagues l on l.id = ids.lg;
insert into matches (id, event_id, day_id, court_id, starts_at, format, sets, result_status, status)
  select ('70000000-0000-0000-0000-00000000000' || n)::uuid, fall, '30000000-0000-0000-0000-000000000006'::uuid, c2, now() - interval '1 minute',
    'fixed'::set_format, 1, (case n when 7 then 'confirmed' else 'none' end)::result_status, (case n when 7 then 'final' else 'scheduled' end)::match_status
  from ids, generate_series(6, 7) n;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a1');
select set_ref(fall, refs.bo, p_day => '30000000-0000-0000-0000-000000000006') from ids, refs;
select pg_temp.check((select count(*) from ref_assignments where match_id = '70000000-0000-0000-0000-000000000006') = 0,
  'a started game with no ref and no score follows the night');
select pg_temp.check((select count(*) from ref_assignments where match_id = '70000000-0000-0000-0000-000000000007' and official_id is null) = 1,
  'one with a score stays without a ref');
reset role;
-- The same for a game without a night, by the day it starts
insert into matches (id, event_id, court_id, starts_at, format, sets) select ('70000000-0000-0000-0000-0000000000a' || n)::uuid, fall, c2,
  now() - make_interval(mins => 1, days => 2 * (n - 8)), 'fixed'::set_format, 1 from ids, generate_series(8, 9) n;
select private.keep_past_refs(fall) from ids;
select pg_temp.check((select array_agg(right(match_id::text, 1)) from ref_assignments where match_id in
  ('70000000-0000-0000-0000-0000000000a8', '70000000-0000-0000-0000-0000000000a9')) = array['9'], 'without a night, only an earlier day is kept');
delete from ref_assignments where match_id = '70000000-0000-0000-0000-0000000000a9';
delete from matches where id in ('70000000-0000-0000-0000-0000000000a8', '70000000-0000-0000-0000-0000000000a9');
delete from ref_assignments where day_id = '30000000-0000-0000-0000-000000000006';
delete from matches where day_id = '30000000-0000-0000-0000-000000000006';

-- Removing: future games open up, links stop
select pg_temp.act('service_role');
insert into access_links (token, kind, event_id, official_id, plays_on)
  select 'ref-token-000000000000000', 'ref', fall, refs.bo, current_date from ids, refs;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a1');
select set_ref(fall, refs.bo, p_match => '70000000-0000-0000-0000-000000000002') from ids, refs;
select remove_season_ref(fall, refs.bo) from ids, refs;
select pg_temp.check((select count(*) from ref_assignments, refs where official_id = refs.bo and event_id = (select fall from ids)) = 0,
  'nothing left for bo');
reset role;
select pg_temp.check((select revoked_at is not null from access_links where token = 'ref-token-000000000000000'), 'link turned off');
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a1');
select pg_temp.err(format('select remove_season_ref(%L, %L)', fall, refs.bo), '%aren''t one of this season%') from ids, refs;

-- Inactive refs can't be added, copied or newly assigned, by function or straight to the table
select set_ref_active(lg, refs.bo, false) from ids, refs;
select pg_temp.err(format('select add_season_ref(%L, %L)', fall, refs.bo), '%aren''t one of this league%') from ids, refs;
select pg_temp.err(format('select set_ref(%L, %L, p_court => %L)', spring, refs.bo, c2), '%active refs%') from ids, refs;
select pg_temp.err(format('insert into ref_assignments (event_id, official_id, court_id) values (%L, %L, %L)', fall, refs.bo, c1),
  '%aren''t one of this league%') from ids, refs;
select pg_temp.check((copy_refs(fall, spring) ->> 'inactive') = '1', 'inactive skipped') from ids;
-- Another league's admin can't put this league's ref on their own season
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a3');
select pg_temp.err(format('insert into ref_assignments (event_id, official_id) values (%L, %L)', kids, refs.ann),
  '%aren''t one of this league%') from ids, refs;
-- A public season shows visitors no refs
reset role;
update seasons set is_private = false where slug = 'fall';
select pg_temp.act('anon');
select pg_temp.check((select count(*) from events, ids where events.id = fall) = 1, 'the season itself is public');
select pg_temp.check((select count(*) from officials) = 0, 'anon reads no officials');
select pg_temp.check((select count(*) from ref_assignments) = 0, 'anon reads no assignments');
select pg_temp.check((select count(*) from league_officials) = 0, 'anon reads no league refs');
select pg_temp.check((select count(*) from event_officials) = 0, 'anon reads no season refs');

reset role;
update seasons set archived_at = now() where slug = 'fall';
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a1');
select pg_temp.err(format('select set_ref(%L, null)', fall), '%Unarchive%') from ids;


-- remove_ref: only this league's admins and refs. Gone from every season, archived too; played games keep them, and they
-- stay a player who can be added again.
reset role;
update seasons set archived_at = null where slug = 'fall';
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a1');
select set_ref_active(lg, refs.ann, true), add_season_ref(fall, refs.ann) from ids, refs;
select set_ref(fall, refs.ann, p_match => '70000000-0000-0000-0000-000000000002') from ids, refs;
select set_ref(fall, refs.ann, p_day => '30000000-0000-0000-0000-000000000001') from ids, refs;
select set_ref(fall, refs.ann) from ids, refs;
select pg_temp.act('service_role');
insert into access_links (token, kind, event_id, official_id, plays_on)
  select 'ref-token-000000000000001', 'ref', fall, refs.ann, current_date from ids, refs;
reset role;
update seasons set archived_at = now() where slug = 'fall';
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a3');
select pg_temp.err(format('select remove_ref(%L, %L)', lg, refs.ann), '%Only league admins%') from ids, refs;
select pg_temp.err(format('select remove_ref(%L, %L)', jr, refs.ann), '%aren''t one of this league%') from ids, refs;
select pg_temp.act('anon');
select pg_temp.err(format('select remove_ref(%L, %L)', lg, elmer), '%permission denied%') from ids;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a1');
select remove_ref(lg, refs.ann) from ids, refs;
select pg_temp.check((select count(*) from league_officials, refs, ids where official_id = refs.ann and league_id = lg) = 0, 'off the league');
select pg_temp.check((select count(*) from event_officials, refs where official_id = refs.ann) = 0, 'off its seasons');
select pg_temp.check((select count(*) from ref_assignments, refs where official_id = refs.ann and match_id is null) = 0, 'no rules left');
select pg_temp.check((select count(*) from ref_assignments, refs where official_id = refs.ann
  and match_id = '70000000-0000-0000-0000-000000000002') = 0, 'the upcoming game opens up');
select pg_temp.check((select count(*) from ref_assignments, refs where official_id = refs.ann and match_id in
  ('70000000-0000-0000-0000-000000000003', '70000000-0000-0000-0000-000000000004')) = 2, 'played games keep ann');
select pg_temp.check((select count(*) from players, ids where id = ann) = 1, 'still a player');
reset role;
select pg_temp.check((select revoked_at is not null from access_links where token = 'ref-token-000000000000001'), 'link turned off for good');
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a1');
select pg_temp.err(format('select remove_ref(%L, %L)', lg, refs.ann), '%aren''t one of this league%') from ids, refs;
select pg_temp.check(add_ref(lg, ann) is not null, 'can be added again') from ids;

rollback;
