-- Two sessions sending disputes at once can't both get past a limit. Needs real commits (the second session has to
-- see the data), so it cleans up after itself. Uses dblink for the second and third sessions.
create extension if not exists dblink;

create function pg_temp.check(p_ok boolean, p_what text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_what; end if;
end;
$$;

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f7', 'race@example.com');
insert into organizations (id, slug, name) values ('11000000-0000-0000-0000-0000000000f7', 'race', 'Race Rec');
insert into leagues (id, org_id, slug, name, is_main) values
  ('21000000-0000-0000-0000-0000000000f7', '11000000-0000-0000-0000-0000000000f7', 'race', 'Race Rec', true);
insert into events (id, league_id, kind, name) values
  ('31000000-0000-0000-0000-0000000000f7', '21000000-0000-0000-0000-0000000000f7', 'tournament', 'Race');
insert into matches (id, event_id, format, sets)
  select ('71000000-0000-0000-0000-0000000000f' || n)::uuid, '31000000-0000-0000-0000-0000000000f7', 'fixed', 1
  from generate_series(1, 2) n;
-- This visitor has four already: the fifth is the last one allowed this hour
insert into score_disputes (match_id, sets, name, sender_key)
  select '71000000-0000-0000-0000-0000000000f2', '[]', 'x', 'visitor' from generate_series(1, 4);

select dblink_connect(c, format('host=%s port=%s dbname=%s user=%s', split_part(current_setting('unix_socket_directories'), ',', 1),
  current_setting('port'), current_database(), current_user)) from unnest(array['one', 'two']) c;
select dblink_exec(c, $q$set request.jwt.claims = '{"role":"service_role"}'$q$) from unnest(array['one', 'two']) c;
select dblink_exec('one', 'begin');
select * from dblink('one', $q$select open_score_dispute('71000000-0000-0000-0000-0000000000f1', '[]', null, 'a', null, null, null, 'visitor')$q$)
  as t(id uuid);
-- The second, on another game, has to wait for the first
select dblink_send_query('two',
  $q$select open_score_dispute('71000000-0000-0000-0000-0000000000f2', '[]', null, 'b', null, null, null, 'visitor')$q$);
select pg_sleep(0.3);
select pg_temp.check(dblink_is_busy('two') = 1, 'the second waits for the first');
select dblink_exec('one', 'commit');
-- false: hand back the error as a notice instead of raising it
select * from dblink_get_result('two', false) as t(id uuid);
select pg_temp.check(dblink_error_message('two') like '%Too many%', 'the second is over the limit');
select pg_temp.check((select count(*) from score_disputes where sender_key = 'visitor') = 5, 'five, not six');
select dblink_disconnect(c) from unnest(array['one', 'two']) c;

delete from organizations where slug = 'race';
delete from auth.users where id = '00000000-0000-0000-0000-0000000000f7';
drop extension dblink;
