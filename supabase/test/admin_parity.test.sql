-- "Also a player" and the activity log's row-level security. Rolled back at the end.
begin;

create function pg_temp.act(p_sub uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', p_sub)::text, true);
  set local role authenticated;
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

-- a: org owner, c: league admin only, b: stranger
insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a', 'owner@example.com', now()),
  ('00000000-0000-0000-0000-00000000000b', 'stranger@example.com', now()),
  ('00000000-0000-0000-0000-00000000000c', 'leagueadmin@example.com', now());
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select create_organization('Harbor', 'harbor', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a');
select create_organization('Pine', 'pine', '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000b');
reset role;
insert into league_admins (league_id, user_id) select id, '00000000-0000-0000-0000-00000000000c' from leagues where slug = 'harbor';
insert into players (id, org_id, slug, first_name, last_name)
  select '00000000-0000-0000-0000-0000000000f1', id, 'jo-park', 'Jo', 'Park' from organizations where slug = 'harbor';
insert into players (id, org_id, slug, first_name, last_name)
  select '00000000-0000-0000-0000-0000000000f2', id, 'sam-lee', 'Sam', 'Lee' from organizations where slug = 'pine';
insert into activity_log (league_id, action) select id, a from leagues, unnest(array['org_admin_invited', 'player_added']) a
  where slug = 'harbor';

select pg_temp.act('00000000-0000-0000-0000-00000000000a');
select pg_temp.check((select count(*) from activity_log) = 2, 'an org admin reads organization and league events');
insert into admin_players select id, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000f1'
  from organizations where slug = 'harbor';
select pg_temp.check(pg_temp.fails($q$insert into admin_players select id, '00000000-0000-0000-0000-00000000000c',
  '00000000-0000-0000-0000-0000000000f1' from organizations where slug = 'harbor'$q$), 'you can only link yourself');
select pg_temp.check(pg_temp.fails($q$update admin_players set player_id = '00000000-0000-0000-0000-0000000000f2'$q$),
  'the player must belong to that organization');
reset role;

select pg_temp.act('00000000-0000-0000-0000-00000000000c');
select pg_temp.check((select array_agg(action) from activity_log) = array['player_added'],
  'a league admin doesn''t read organization events');
select pg_temp.check((select count(*) from admin_players) = 1, 'other admins see who is linked');
select pg_temp.check(pg_temp.fails($q$insert into admin_players select id, '00000000-0000-0000-0000-00000000000c',
  '00000000-0000-0000-0000-0000000000f1' from organizations where slug = 'harbor'$q$), 'one login per player');
reset role;

select pg_temp.act('00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select count(*) from activity_log) = 0, 'a stranger reads no events');
select pg_temp.check((select count(*) from admin_players) = 0, 'a stranger sees no links');
select pg_temp.check(pg_temp.fails($q$insert into admin_players select id, '00000000-0000-0000-0000-00000000000b',
  '00000000-0000-0000-0000-0000000000f1' from organizations where slug = 'harbor'$q$), 'a stranger can''t link to another organization');
reset role;

rollback;
