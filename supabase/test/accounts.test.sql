-- Site admins, invites and the server-only tables, run as each kind of user. Rolled back at the end. Made-up names only.
begin;

create function pg_temp.act(p_role text, p_sub uuid default null, p_email text default null) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('role', p_role, 'sub', p_sub, 'email', p_email)::text, true);
  execute format('set local role %I', p_role);
end;
$$;
create function pg_temp.check(p_ok boolean, p_what text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_what; end if;
end;
$$;

insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a', 'owner@example.com', now()),
  ('00000000-0000-0000-0000-00000000000b', 'stranger@example.com', now()),
  ('00000000-0000-0000-0000-00000000000c', 'founder@example.com', now()),
  ('00000000-0000-0000-0000-00000000000d', 'helper@example.com', now());
insert into organizations (id, slug, name) values ('a0000000-0000-0000-0000-000000000001', 'sandbar', 'Sandbar Volleyball');
insert into leagues (id, org_id, is_main, slug, name, is_private) values ('10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', true, 'sandbar', 'Sandbar Volleyball', true);
insert into league_admins values ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner');
insert into league_invites (league_id, email) values ('10000000-0000-0000-0000-000000000001', 'new@example.com');
insert into site_admins (email, from_settings) values ('founder@example.com', true);
insert into site_admins (email, phone) values ('helper@example.com', '5550100100');
insert into contact_messages (topic, email, message) values ('help', 'x@example.com', 'hi');
insert into site_content (key, body) values ('about', 'About us');

-- A site admin from settings can read a private league and its invites
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c', 'founder@example.com');
select pg_temp.check((select count(*) from leagues) = 1, 'a site admin can read a private league');
select pg_temp.check((select count(*) from league_invites) = 1, 'a site admin can read invites');
reset role;

-- Someone who signed up with the founder's address but never confirmed it is not a site admin
update auth.users set email_confirmed_at = null where id = '00000000-0000-0000-0000-00000000000c';
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c', 'founder@example.com');
select pg_temp.check((select count(*) from leagues) = 0, 'an unconfirmed email is not a site admin');
reset role;
update auth.users set email_confirmed_at = now() where id = '00000000-0000-0000-0000-00000000000c';

-- An invited site admin passes only after entering a code since login
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000d', 'helper@example.com');
select pg_temp.check((select count(*) from leagues) = 0, 'an invited site admin without a code is a stranger');
reset role;
insert into site_admin_codes (user_id, code_hash, channel, expires_at, used_at)
  values ('00000000-0000-0000-0000-00000000000d', 'x', 'email', now() + interval '5 minutes', now() + interval '1 second');
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000d', 'helper@example.com');
select pg_temp.check((select count(*) from leagues) = 1, 'an invited site admin with a code can read a private league');
reset role;

-- Owner sees invites; a stranger sees nothing server-only
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a', 'owner@example.com');
select pg_temp.check((select count(*) from league_invites) = 1, 'league admins see their invites');
select pg_temp.check(private.is_league_owner('10000000-0000-0000-0000-000000000001'), 'the owner is an owner');
reset role;

select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000b', 'stranger@example.com');
select pg_temp.check((select count(*) from leagues) = 0, 'a stranger can''t read a private league');
select pg_temp.check((select count(*) from league_invites) = 0, 'a stranger can''t see invites');
select pg_temp.check((select count(*) from site_admins) = 0, 'a stranger can''t see site admins');
select pg_temp.check((select count(*) from site_admin_log) = 0, 'a stranger can''t see the site admin log');
select pg_temp.check((select count(*) from site_admin_codes) = 0, 'a stranger can''t see codes');
select pg_temp.check((select count(*) from contact_messages) = 0, 'a stranger can''t see contact messages');
select pg_temp.check((select count(*) from league_creators) = 0, 'a stranger can''t see league creators');
select pg_temp.check(not private.is_league_owner('10000000-0000-0000-0000-000000000001'), 'a stranger isn''t an owner');
select pg_temp.check((select count(*) from site_content) = 1, 'site content is public');
reset role;

select pg_temp.act('anon');
select pg_temp.check((select count(*) from site_admins) = 0 and (select count(*) from contact_messages) = 0, 'the public can''t see server-only tables');
reset role;

select 'accounts tests passed' as result;
rollback;
