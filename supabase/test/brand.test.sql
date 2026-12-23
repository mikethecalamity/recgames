-- Logos and sponsors: who may change them, what paths and links are accepted, and the archive freeze. Rolled back.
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
  ('00000000-0000-0000-0000-00000000000a', 'orgowner@example.com', now()),
  ('00000000-0000-0000-0000-00000000000b', 'stranger@example.com', now()),
  ('00000000-0000-0000-0000-00000000000c', 'leagueadmin@example.com', now());

select pg_temp.act('service_role');
select create_organization('Harbor Rec', 'harbor', '00000000-0000-0000-0000-00000000000a', 'a');
select create_organization('Pine Hall', 'pine', '00000000-0000-0000-0000-00000000000b', 'b');
update organizations set multiple_leagues = true where slug = 'harbor';
select create_league((select id from organizations where slug = 'harbor'), 'Kids', 'kids');
select create_season((select id from leagues where slug = 'kids'), 'Spring', 'spring', null, null);
reset role;
insert into league_admins (league_id, user_id, role) select id, '00000000-0000-0000-0000-00000000000c', 'owner' from leagues where slug = 'kids';

create temp table ids as
  select o.id as org, l.id as league, s.id as season, (select id from organizations where slug = 'pine') as pine
  from organizations o join leagues l on l.org_id = o.id and l.slug = 'kids' join seasons s on s.league_id = l.id where o.slug = 'harbor';
grant select on ids to anon, authenticated;
create function pg_temp.add(p_org uuid, p_league uuid, p_season uuid, p_name text, p_path text default null, p_url text default null)
returns void language sql as $$
  insert into sponsors (org_id, league_id, season_id, name, logo_path, link_url, sort_order)
  values (p_org, p_league, p_season, p_name, coalesce(p_path, p_org || '/sponsor-0000000a.png'), p_url, 1);
$$;

-- The league admin: their league and seasons, not the organization's list or logo
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c');
select pg_temp.check(pg_temp.denied($q$select pg_temp.add(org, null, null, 'x') from ids$q$), 'a league admin can''t add organization sponsors');
select pg_temp.add(org, league, null, 'League Co') from ids;
select pg_temp.add(org, league, season, 'Season Co') from ids;
update organizations set logo_path = id || '/logo-0000000a.png' where slug = 'harbor';
select pg_temp.check((select logo_path is null from organizations where slug = 'harbor'), 'a league admin can''t set the organization logo');
update leagues set logo_path = org_id || '/logo-0000000a.png' where slug = 'kids';
select pg_temp.check((select logo_path is not null from leagues where slug = 'kids'), 'a league admin sets the league logo');
update seasons set logo_path = (select org from ids) || '/logo-0000000b.png', sponsors_mode = 'add' where id = (select season from ids);
select pg_temp.check((select sponsors_mode = 'add' and logo_path is not null from seasons where id = (select season from ids)),
  'a league admin sets the season logo and sponsor mode');
select pg_temp.check(pg_temp.fails($q$update leagues set logo_path = (select pine from ids) || '/logo-0000000a.png' where slug = 'kids'$q$),
  'a logo must be in the organization''s own folder');
select pg_temp.check(pg_temp.fails($q$update seasons set logo_path = (select pine from ids) || '/logo-0000000a.png' where id = (select season from ids)$q$),
  'a season logo must be in its own organization''s folder too');
select pg_temp.check(pg_temp.fails($q$select pg_temp.add(org, league, null, 'x', pine || '/sponsor-0000000a.png') from ids$q$),
  'a sponsor image must be in the organization''s own folder');
select pg_temp.check(pg_temp.fails($q$select pg_temp.add(org, league, null, 'x', null, 'javascript:alert(1)') from ids$q$),
  'a sponsor link must be a web address');
select pg_temp.check(pg_temp.fails($q$select pg_temp.add(pine, league, null, 'x') from ids$q$), 'a league can''t be filed under another organization');
select pg_temp.check(pg_temp.denied($q$update sponsors set season_id = null where name = 'Season Co'$q$), 'a sponsor can''t move lists');
reset role;

-- The organization owner
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select pg_temp.add(org, null, null, 'Org Co') from ids;
update organizations set logo_path = id || '/logo-0000000a.png' where slug = 'harbor';
select pg_temp.check((select logo_path is not null from organizations where slug = 'harbor'), 'an org admin sets the organization logo');
reset role;

-- A stranger (who runs another organization) and the public
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000b');
select pg_temp.check(pg_temp.denied($q$select pg_temp.add(org, league, null, 'x') from ids$q$), 'a stranger can''t add sponsors');
update sponsors set name = 'Hacked';
delete from sponsors;
select reorder_sponsors(array(select id from sponsors), org, null, null) from ids;
reset role;
select pg_temp.check((select count(*) from sponsors where name <> 'Hacked') = 3, 'a stranger can''t change or delete sponsors');
select pg_temp.act('anon');
select pg_temp.check((select count(*) from sponsors) = 2, 'the public sees organization and public league sponsors, not a private season''s');
select pg_temp.check(pg_temp.denied($q$select reorder_sponsors('{}', gen_random_uuid(), null, null)$q$), 'the public can''t reorder');
reset role;

-- Archiving freezes what the season showed: the organization's list, the league's (its mode adds them), then its own
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c');
update leagues set sponsors_mode = 'add' where slug = 'kids';
select set_season_archived(season, true) from ids;
select pg_temp.check((select sponsors_mode from seasons where id = (select season from ids)) = 'own', 'an archived season has its own list');
select pg_temp.check(
  (select string_agg(name, ',' order by sort_order) from sponsors where season_id = (select season from ids)) = 'Org Co,League Co,Season Co',
  'the frozen list is the organization''s, the league''s, then the season''s own');
reset role;

-- Archiving freezes the logo too: the season's own, else the league's, else the organization's
select pg_temp.check((select logo_path like '%/logo-0000000b.png' from seasons where id = (select season from ids)), 'a season keeps its own logo');
select create_season(league, 'Fall', 'fall', null, null) from ids;
select create_season(league, 'Winter', 'winter', null, null) from ids;
update leagues set logo_path = org_id || '/logo-0000000c.png' where slug = 'kids';
update seasons set archived_at = now() where slug = 'fall';
update leagues set logo_path = null where slug = 'kids';
update seasons set archived_at = now() where slug = 'winter';
update organizations set logo_path = id || '/logo-0000000d.png' where slug = 'harbor';
select pg_temp.check((select logo_path like '%/logo-0000000c.png' from seasons where slug = 'fall'), 'an archived season keeps the league logo it had');
select pg_temp.check((select logo_path like '%/logo-0000000a.png' from seasons where slug = 'winter'), 'or the organization''s');

rollback;
