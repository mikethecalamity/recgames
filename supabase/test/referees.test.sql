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
  '60000000-0000-0000-0000-000000000009'), '%isn''t part of this season%') from ids;

-- "Every game", then one court changes and the other keeps it
select set_ref(spring, refs.ann) from ids, refs;
select set_ref(spring, refs.bo, p_court => c2) from ids, refs;
select pg_temp.check((select count(*) from ref_assignments, ids where event_id = spring and court_id is null and day_id is null
  and match_id is null) = 0, 'every game became per court');
select pg_temp.check((select official_id from ref_assignments, ids where event_id = spring and court_id = c1) = (select ann from refs),
  'court 1 keeps the ref');
select set_ref(spring, null, p_day => '30000000-0000-0000-0000-000000000009') from ids;

-- Copy: the list and court 1 (fall doesn't use court 2), no swaps, and it says so
select pg_temp.check(copy_refs(fall, spring) = jsonb_build_object('refs', 2, 'inactive', 0, 'copied', jsonb_build_array(c1),
  'unused', jsonb_build_array(c2), 'chosen', '[]'::jsonb), 'copy report') from ids;
select pg_temp.check((select count(*) from ref_assignments, ids where event_id = fall and day_id is not null) = 0, 'no swaps copied');
select set_ref(fall, refs.bo, p_court => c1) from ids, refs;
select pg_temp.check((copy_refs(fall, spring) -> 'chosen') = jsonb_build_array(c1), 'a choice is never overwritten') from ids;
select pg_temp.check((select official_id from ref_assignments, ids where event_id = fall and court_id = c1 and day_id is null) =
  (select bo from refs), 'bo still on court 1');

-- Changing the usual ref leaves the played game with who had it
select pg_temp.check((select official_id from ref_assignments where match_id = '70000000-0000-0000-0000-000000000001') =
  (select ann from refs), 'the past game stays with ann');
reset role;
delete from ref_assignments where match_id = '70000000-0000-0000-0000-000000000001';

-- Removing: past games keep the ref, future ones open up, links stop
select pg_temp.act('service_role');
insert into access_links (token, kind, event_id, official_id) select 'ref-token-000000000000000', 'ref', fall, refs.bo from ids, refs;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a1');
select set_ref(fall, refs.bo, p_match => '70000000-0000-0000-0000-000000000002') from ids, refs;
select remove_season_ref(fall, refs.bo) from ids, refs;
select pg_temp.check((select array_agg(match_id::text) from ref_assignments, ids, refs where event_id = fall and official_id = refs.bo)
  = array['70000000-0000-0000-0000-000000000001'], 'only the past game is still theirs');
reset role;
select pg_temp.check((select revoked_at is not null from access_links where token = 'ref-token-000000000000000'), 'link turned off');
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a1');
select pg_temp.err(format('select remove_season_ref(%L, %L)', fall, refs.bo), '%aren''t one of this season%') from ids, refs;

-- Inactive refs can't be added to a season or copied
select set_ref_active(lg, refs.bo, false) from ids, refs;
select pg_temp.err(format('select add_season_ref(%L, %L)', fall, refs.bo), '%aren''t one of this league%') from ids, refs;
select pg_temp.check((copy_refs(fall, spring) ->> 'inactive') = '1', 'inactive skipped') from ids;

reset role;
update seasons set archived_at = now() where slug = 'fall';
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a1');
select pg_temp.err(format('select set_ref(%L, null)', fall), '%Unarchive%') from ids;

rollback;
