-- Divisions in a season: supabase/test/run.sh runs this after every migration.
begin;
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAILED: %', what; end if; end; $$;
create function pg_temp.act(r text, uid uuid default null) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', r)::text, true);
  execute format('set local role %I', r);
end; $$;
create function pg_temp.err(p_sql text, p_like text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then
    if sqlerrm not like p_like then raise exception 'Expected "%", got: %', p_like, sqlerrm; end if;
    return;
  end;
  raise exception 'Expected an error like "%" from %', p_like, p_sql;
end; $$;

insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'admin@example.com'), ('00000000-0000-0000-0000-00000000000b', 'other@example.com');
insert into organizations (id, slug, name) values ('a0000000-0000-0000-0000-000000000001', 'heron', 'Heron');
insert into leagues (id, org_id, slug, name, is_main) values ('10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'heron', 'Heron', true);
insert into league_admins (league_id, user_id) values ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a');
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select create_season('10000000-0000-0000-0000-000000000001', 'Spring', 'spring', null, null);
create function pg_temp.sid(p_slug text default 'spring') returns uuid language sql as $$ select id from seasons where slug = p_slug $$;
create function pg_temp.names(p_slug text default 'spring') returns text language sql as $$
  select string_agg(name, ',' order by sort_order) from divisions where season_id = pg_temp.sid(p_slug) $$;
create function pg_temp.did(p_name text) returns uuid language sql as $$ select id from divisions where season_id = pg_temp.sid() and name = p_name $$;

-- Never on with fewer than two, even straight through the database
select pg_temp.err($q$select save_divisions(pg_temp.sid(), true, true, '[{"name":"North"}]')$q$, 'Name at least two%');
select pg_temp.err($q$select save_divisions(pg_temp.sid(), true, true, '[{"name":"North"},{"name":" north "}]')$q$, 'Two divisions have the same name');
select pg_temp.err($q$select save_divisions(pg_temp.sid(), true, true, '[{"name":"North"},{"name":" "}]')$q$, 'Name every%');
select pg_temp.check(jsonb_array_length(save_divisions(pg_temp.sid(), false, true, '[{"name":"North"}]')) = 1, 'one is kept while off');
select pg_temp.err($q$update seasons set divisions_on = true$q$, '%permission denied%');
select pg_temp.err($q$delete from divisions$q$, '%permission denied%');
reset role;
select pg_temp.err($q$update seasons set divisions_on = true$q$, 'Name at least two%');
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');

select save_divisions(pg_temp.sid(), true, false, jsonb_build_array(jsonb_build_object('id', pg_temp.did('North'), 'name', 'North'), '{"name":"South"}'::jsonb, '{"name":"East"}'::jsonb));
select pg_temp.check(pg_temp.names() = 'North,South,East' and (select divisions_on and not cross_division_counts from seasons), 'three, on');
insert into teams (season_id, name, division_id) values (pg_temp.sid(), 'Kites', pg_temp.did('North')), (pg_temp.sid(), 'Terns', pg_temp.did('East'));
-- Two trade names and one goes: its team has none
select pg_temp.err($q$select save_divisions(pg_temp.sid(), true, true, jsonb_build_array(jsonb_build_object('id', pg_temp.did('South'), 'name', 'North'), jsonb_build_object('id', pg_temp.did('North'), 'name', 'South')))$q$, 'The divisions changed%');
select save_divisions(pg_temp.sid(), true, true, jsonb_build_array(jsonb_build_object('id', pg_temp.did('South'), 'name', 'North'), jsonb_build_object('id', pg_temp.did('North'), 'name', 'South')), array[pg_temp.did('East')]);
select pg_temp.check(pg_temp.names() = 'North,South', 'traded names');
select pg_temp.check((select d.name = 'South' from teams t join divisions d on d.id = t.division_id where t.name = 'Kites') and (select division_id is null from teams where name = 'Terns'), 'teams follow their division');
select pg_temp.err($q$select save_divisions(pg_temp.sid(), true, true, '[{"name":"A"},{"id":"00000000-0000-0000-0000-000000000009","name":"B"}]')$q$, 'The divisions changed%');

-- Its own brackets take a division's new name
reset role;
insert into brackets (event_id, key, name) select e.id, k, n from events e join seasons s on s.id = e.season_id and s.slug = 'spring',
  (values ('finals-d1', 'North · Finals'), ('finals-d2', 'South · Finals'), ('gold', 'Gold')) v(k, n);
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select save_divisions(pg_temp.sid(), true, true, jsonb_build_array(jsonb_build_object('id', pg_temp.did('North'), 'name', 'South'), jsonb_build_object('id', pg_temp.did('South'), 'name', 'West')));
select pg_temp.check((select string_agg(name, ',' order by key) from brackets) = 'South · Finals,West · Finals,Gold', 'brackets follow the names');
select save_divisions(pg_temp.sid(), true, true, jsonb_build_array(jsonb_build_object('id', pg_temp.did('South'), 'name', 'North'), jsonb_build_object('id', pg_temp.did('West'), 'name', 'South')));
-- A playoff score holds the divisions where they are
reset role;
insert into matches (event_id, bracket_id, bracket_key, result_status) select event_id, id, 'gold:W1-1', 'confirmed' from brackets where key = 'gold';
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select pg_temp.err($q$select save_divisions(pg_temp.sid(), true, true, jsonb_build_array(jsonb_build_object('id', pg_temp.did('North'), 'name', 'North'), '{"name":"Q"}'::jsonb), array[pg_temp.did('South')])$q$, 'The playoffs have scores%');
reset role;
delete from brackets;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');

-- Another season takes the names, not the teams
select create_season_from('10000000-0000-0000-0000-000000000001', 'Fall', 'fall', null, null, pg_temp.sid(), '[]');
select pg_temp.check(pg_temp.names('fall') = 'North,South' and (select divisions_on and cross_division_counts from seasons where slug = 'fall')
  and (select count(*) = 0 from teams where season_id = pg_temp.sid('fall')), 'the names come along');

-- Off keeps the names and the teams'
select save_divisions(pg_temp.sid(), false, true, (select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort_order) from divisions where season_id = pg_temp.sid()));
select pg_temp.check(pg_temp.names() = 'North,South' and (select division_id is not null from teams where name = 'Kites') and (select not divisions_on from seasons where slug = 'spring'), 'off keeps them');
-- An import with two or more turns them on; with one it doesn't
select create_season('10000000-0000-0000-0000-000000000001', 'Winter', 'winter', null, null);
select import_teams(pg_temp.sid('winter'), '[{"name":"A","division":"Rec"},{"name":"B","division":"rec"}]');
select pg_temp.check((select not divisions_on from seasons where slug = 'winter') and pg_temp.names('winter') = 'Rec', 'one division stays off');
select import_teams(pg_temp.sid('winter'), '[{"name":"A","division":"Rec"},{"name":"C","division":"Open"}]');
select pg_temp.check((select divisions_on from seasons where slug = 'winter') and pg_temp.names('winter') = 'Rec,Open', 'two turn them on');
delete from teams where season_id = pg_temp.sid('winter');
reset role;
delete from seasons where slug = 'winter';
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000b');
select pg_temp.err($q$select save_divisions(pg_temp.sid('fall'), false, true, '[]')$q$, 'Only league admins%');
reset role;
delete from seasons where slug = 'fall';
select pg_temp.check((select count(*) = 2 from divisions), 'a season goes with its divisions');
rollback;
