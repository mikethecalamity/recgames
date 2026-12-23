-- A game's score by quarter or inning: who saves it, and that it adds up. Rolled back.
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
  ('00000000-0000-0000-0000-00000000000a', 'owner@example.com', now()),
  ('00000000-0000-0000-0000-00000000000b', 'stranger@example.com', now());
select pg_temp.act('service_role');
select create_organization('Harbor Rec', 'harbor', '00000000-0000-0000-0000-00000000000a', 'a');
select create_season((select id from leagues), 'Spring', 'spring', null, null);
reset role;
insert into events (id, league_id, season_id, name)
  select '30000000-0000-0000-0000-000000000001', league_id, id, 'Spring' from seasons on conflict do nothing;
insert into teams (id, season_id, name)
  select t.id::uuid, s.id, t.name from seasons s, (values ('40000000-0000-0000-0000-000000000001', 'Otters'), ('40000000-0000-0000-0000-000000000002', 'Herons')) t(id, name);
insert into matches (id, event_id, home_team_id, away_team_id, format, sets)
  select '50000000-0000-0000-0000-000000000001', (select id from events limit 1), '40000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000002', 'fixed', 1;
create function pg_temp.save(p text) returns void language sql as $$ select save_match_periods('50000000-0000-0000-0000-000000000001', p::jsonb) $$;

select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select pg_temp.check(pg_temp.fails($q$select pg_temp.save('[[1,0]]')$q$), 'needs a final score first');
select save_match_result('50000000-0000-0000-0000-000000000001', '[{"home":5,"away":3}]');
select pg_temp.save('[[2,3],[3,0]]');
select pg_temp.check((select periods = '[[2,3],[3,0]]' from matches), 'an admin saves the innings');
select pg_temp.check(pg_temp.fails($q$select pg_temp.save('[[2,3],[2,0]]')$q$), 'they add up to the final score');
select pg_temp.check(pg_temp.fails($q$select pg_temp.save('[[5,3,1]]')$q$) and pg_temp.fails($q$select pg_temp.save('[["5",3]]')$q$)
  and pg_temp.fails($q$select pg_temp.save('[[6,3],[-1,0]]')$q$) and pg_temp.fails($q$select pg_temp.save('[]')$q$)
  and pg_temp.fails($q$select pg_temp.save('{}')$q$) and pg_temp.fails($q$select pg_temp.save('[[null,3],[5,0]]')$q$), 'only pairs of whole numbers');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000b');
select pg_temp.check(pg_temp.denied($q$select pg_temp.save('[[5,3]]')$q$), 'a stranger can''t');
reset role;
select pg_temp.act('anon');
select pg_temp.check(pg_temp.denied($q$select pg_temp.save('[[5,3]]')$q$), 'the public can''t');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select pg_temp.save(null);
select pg_temp.check((select periods is null from matches), 'and clears them');
reset role;

rollback;
