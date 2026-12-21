-- Standings columns: who may change them, on the league and on a season. Rolled back at the end. Made-up names only.
begin;

create function pg_temp.act(p_role text, p_sub uuid default null) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    case when p_sub is null then json_build_object('role', p_role)::text
         else json_build_object('role', p_role, 'sub', p_sub)::text end, true);
  execute format('set local role %I', p_role);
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
create function pg_temp.check(p_ok boolean, p_what text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_what; end if;
end;
$$;

insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a', 'admin@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'stranger@example.com');
insert into organizations (id, slug, name) values ('a0000000-0000-0000-0000-000000000001', 'sandbar', 'Sandbar Volleyball');
insert into leagues (id, org_id, is_main, slug, name) values ('10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', true, 'sandbar', 'Sandbar Volleyball');
insert into league_admins values ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner');
insert into seasons (id, league_id, slug, name) values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '2027-spring', 'Spring 2027');
insert into events (id, league_id, season_id, name)
  values ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Spring 2027');

select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000b');
update leagues set standings_columns = '{match_wins}';
update events set standings_columns = '{match_wins}';
reset role;
select pg_temp.check((select standings_columns is null from leagues), 'a stranger can''t change the league''s columns');
select pg_temp.check((select standings_columns is null from events), 'a stranger can''t change a season''s columns');
select pg_temp.act('anon');
select pg_temp.check(pg_temp.fails($q$update leagues set standings_columns = '{match_wins}'$q$), 'the public can''t change columns');
reset role;

select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
update leagues set standings_columns = '{set_pct,match_wins}';
update events set standings_columns = '{point_diff}';
select pg_temp.check((select standings_columns = '{set_pct,match_wins}' from leagues), 'a league admin picks the columns, in order');
select pg_temp.check((select standings_columns = '{point_diff}' from events), 'a league admin overrides them for a season');
select pg_temp.check(pg_temp.fails($q$update leagues set standings_columns = '{lucky}'$q$), 'unknown columns are refused');
select pg_temp.check(pg_temp.fails($q$update leagues set standings_columns = '{}'$q$), 'an empty list is refused');
update events set standings_columns = null;
select pg_temp.check((select standings_columns is null from events), 'a season goes back to the league''s');

rollback;
