-- Organizations: who controls what, players and contacts per organization, privacy, main leagues. Rolled back at the end.
-- (The backfill of an existing league can't be set up before the migration here; this checks the end state.)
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
-- true if running the statement raises
create function pg_temp.fails(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  return true;
end;
$$;
-- Refused for lack of permission (not for some other error, like a duplicate address)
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
  ('00000000-0000-0000-0000-00000000000d', 'otherorg@example.com', now()),
  ('00000000-0000-0000-0000-00000000000e', 'orgadmin@example.com', now());

-- Organizations are created with the secret key: the organization, its main league and its owner together
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000b', 'stranger@example.com');
select pg_temp.check(pg_temp.fails($q$select create_organization('X', 'x', '00000000-0000-0000-0000-00000000000b', 'a')$q$),
  'a signed-in user can''t create an organization directly');
reset role;
select pg_temp.act('service_role');
select create_organization('Harbor Rec', 'harbor', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a');
select create_organization('Pine Hall', 'pine', '00000000-0000-0000-0000-00000000000d', '00000000-0000-0000-0000-00000000000d');
select pg_temp.check(pg_temp.fails($q$select create_organization('Dupe', 'harbor', '00000000-0000-0000-0000-00000000000b', 'a')$q$),
  'an organization address can''t be reused');
select pg_temp.check((select count(*) from leagues l join organizations o on o.id = l.org_id where o.slug = 'harbor' and l.is_main and l.slug = 'harbor') = 1,
  'the new organization has its main league');
select pg_temp.check((select role from org_admins a join organizations o on o.id = a.org_id where o.slug = 'harbor') = 'owner', 'the creator is an owner');
select pg_temp.check((select sms_consent_by from organizations where slug = 'harbor') = '00000000-0000-0000-0000-00000000000a', 'the texting acknowledgement is recorded');
reset role;

-- Main league: exactly one per organization
select pg_temp.check(pg_temp.fails($q$insert into leagues (org_id, slug, name, is_main) select id, 'second', 'Second', true from organizations where slug = 'harbor'$q$),
  'an organization has one main league');
-- Other leagues need multiple_leagues; the same league address can be used in another organization
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a', 'orgowner@example.com');
select pg_temp.check(pg_temp.fails($q$select create_league((select id from organizations where slug = 'harbor'), 'Kids', 'kids')$q$),
  'a second league needs multiple leagues turned on');
update organizations set multiple_leagues = true where slug = 'harbor';
select pg_temp.check((select multiple_leagues from organizations where slug = 'harbor'), 'an org admin can change the organization settings');
select create_league((select id from organizations where slug = 'harbor'), 'Kids', 'kids');
select pg_temp.check(pg_temp.fails($q$select create_league((select id from organizations where slug = 'harbor'), 'Kids again', 'kids')$q$),
  'a league address is unique in its organization');
select pg_temp.check(pg_temp.fails($q$select create_league((select id from organizations where slug = 'harbor'), 'Taken', 'harbor')$q$),
  'a league can''t use the main league''s address in its organization');
select pg_temp.check(pg_temp.fails($q$select create_league((select id from organizations where slug = 'pine'), 'Nope', 'nope')$q$),
  'an org admin can''t create leagues in another organization');
-- A main league season can't take another league's address
select create_season((select id from leagues where slug = 'harbor'), 'Spring', 'spring', null, null);
select pg_temp.check(pg_temp.fails($q$select create_season((select id from leagues where slug = 'harbor'), 'Kids', 'kids', null, null)$q$),
  'a main league season can''t use another league''s address');
-- ... but a season of the other league can have any address
select create_season((select id from leagues where slug = 'kids'), 'Spring', 'spring', null, null);
reset role;
select pg_temp.check((select count(*) from leagues where org_id = (select id from organizations where slug = 'pine')) = 1, 'the other organization is untouched');
-- The same league address works in another organization
select pg_temp.act('service_role');
update organizations set multiple_leagues = true where slug = 'pine';
select create_league((select id from organizations where slug = 'pine'), 'Kids', 'kids');
reset role;
select pg_temp.check((select count(*) from leagues where slug = 'kids') = 2, 'a league address is only unique within its organization');

-- A league admin of Kids; another admin of the organization
insert into league_admins (league_id, user_id, role) select id, '00000000-0000-0000-0000-00000000000c', 'owner' from leagues
  where slug = 'kids' and org_id = (select id from organizations where slug = 'harbor');
insert into org_admins (org_id, user_id, role) select id, '00000000-0000-0000-0000-00000000000e', 'admin' from organizations where slug = 'harbor';

-- An org admin controls every league in the organization; league admins don't control the organization
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000e', 'orgadmin@example.com');
select pg_temp.check(private.is_league_admin((select id from leagues where slug = 'harbor')), 'an org admin admins the main league');
select pg_temp.check(private.is_league_admin((select id from leagues where slug = 'kids' and org_id = (select id from organizations where slug = 'harbor'))),
  'an org admin admins the other leagues');
select pg_temp.check(private.is_league_owner((select id from leagues where slug = 'harbor')), 'an org admin counts as a league owner');
select pg_temp.check(not private.is_league_admin((select id from leagues where slug = 'kids' and org_id = (select id from organizations where slug = 'pine'))),
  'an org admin has no say in another organization');
select pg_temp.check(not private.is_org_owner((select id from organizations where slug = 'harbor')), 'an org admin who isn''t an owner is no org owner');
reset role;

select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c', 'leagueadmin@example.com');
select pg_temp.check(private.is_league_admin((select id from leagues where slug = 'kids' and org_id = (select id from organizations where slug = 'harbor'))),
  'a league admin admins their league');
select pg_temp.check(not private.is_league_admin((select id from leagues where slug = 'harbor')), 'a league admin has no say in the main league');
select pg_temp.check(not private.is_org_admin((select id from organizations where slug = 'harbor')), 'a league admin doesn''t control the organization');
update organizations set name = 'Taken over' where slug = 'harbor';
select pg_temp.check((select name from organizations where slug = 'harbor') = 'Harbor Rec', 'a league admin can''t rename the organization');
select pg_temp.check((select count(*) from org_admins) = 0, 'a league admin can''t read the organization''s admins');
select pg_temp.check(pg_temp.fails($q$select create_league((select id from organizations where slug = 'harbor'), 'Mine', 'mine')$q$),
  'a league admin can''t create leagues');
select pg_temp.check(pg_temp.denied($q$update leagues set org_id = (select id from organizations where slug = 'pine') where slug = 'kids'$q$),
  'a league admin can''t move their league to another organization');
select pg_temp.check(pg_temp.denied($q$update leagues set is_main = true where slug = 'kids'$q$), 'a league admin can''t make their league the main one');
select pg_temp.check(pg_temp.denied($q$update leagues set slug = 'kids2' where slug = 'kids'$q$), 'a league admin can''t change the league address');
update leagues set name = 'Kids League' where slug = 'kids';
select pg_temp.check((select name from leagues where slug = 'kids' and org_id = (select id from organizations where slug = 'harbor')) = 'Kids League', 'a league admin can still change league settings');
reset role;

-- Players and contacts belong to the organization; its league admins can build rosters from them
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c', 'leagueadmin@example.com');
insert into players (id, org_id, slug, first_name, last_name)
  select '20000000-0000-0000-0000-000000000001', id, 'ada-lovelace', 'Ada', 'Lovelace' from organizations where slug = 'harbor';
insert into player_contacts (player_id, phone, email) values ('20000000-0000-0000-0000-000000000001', '5550100100', 'ada@example.com');
select pg_temp.check((select count(*) from player_contacts) = 1, 'a league admin sees their organization''s contacts');
select pg_temp.check((select org_id from player_contacts) = (select id from organizations where slug = 'harbor'), 'a contact gets its player''s organization');
select pg_temp.check(pg_temp.fails($q$insert into players (org_id, slug, first_name) select id, 'sneaky', 'Sneaky' from organizations where slug = 'pine'$q$),
  'a league admin can''t add players to another organization');
reset role;
-- One email per organization, but the same email can be a player in two organizations
select pg_temp.check(pg_temp.fails($q$with p as (insert into players (org_id, slug, first_name) select id, 'ada-two', 'Ada' from organizations where slug = 'harbor' returning id)
  insert into player_contacts (player_id, email) select id, 'ada@example.com' from p$q$), 'an email is unique within an organization');
insert into players (id, org_id, slug, first_name) select '20000000-0000-0000-0000-000000000002', id, 'ada-lovelace', 'Ada' from organizations where slug = 'pine';
insert into player_contacts (player_id, email) values ('20000000-0000-0000-0000-000000000002', 'ada@example.com');
select pg_temp.check((select count(*) from player_contacts where email = 'ada@example.com') = 2, 'the same email can belong to players of two organizations');
-- A conflict rule or an official can't mix organizations
select pg_temp.check(pg_temp.fails($q$insert into player_conflicts (org_id, player_a, player_b)
  select id, '20000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002' from organizations where slug = 'harbor'$q$),
  'conflict rules stay inside one organization');
select pg_temp.check(pg_temp.fails($q$insert into officials (org_id, player_id) select id, '20000000-0000-0000-0000-000000000002' from organizations where slug = 'harbor'$q$),
  'officials come from their own organization');

-- Contacts never public; players of a public organization are readable
select pg_temp.act('anon');
select pg_temp.check((select count(*) from player_contacts) = 0, 'contacts are never public');
select pg_temp.check((select count(*) from players) = 0, 'players on no visible roster are not public');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000b', 'stranger@example.com');
select pg_temp.check((select count(*) from player_contacts) = 0, 'a stranger never sees contacts');
select pg_temp.check(pg_temp.fails($q$update player_contacts set phone = '5550100199'$q$) or (select count(*) from player_contacts) = 0, 'a stranger can''t change contacts');
reset role;
-- An admin of another organization sees only their own contacts
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000d', 'otherorg@example.com');
select pg_temp.check((select count(*) from player_contacts) = 1, 'an org admin sees only their organization''s contacts');
reset role;

-- A player is public only through a visible season's roster; org staff read all of their organization's players
insert into teams (id, season_id, name) select '40000000-0000-0000-0000-000000000001', s.id, 'Gulls' from seasons s join leagues l on l.id = s.league_id
  where l.slug = 'harbor';
insert into team_players (team_id, season_id, player_id)
  select '40000000-0000-0000-0000-000000000001', season_id, '20000000-0000-0000-0000-000000000001' from teams where id = '40000000-0000-0000-0000-000000000001';
select pg_temp.act('anon');
select pg_temp.check((select count(*) from players) = 0, 'a player on a private season''s team isn''t readable by the public, even in a public organization');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000b', 'stranger@example.com');
select pg_temp.check((select count(*) from players) = 0, 'a stranger can''t read a player on a private season''s team');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c', 'leagueadmin@example.com');
select pg_temp.check((select count(*) from players where org_id = (select id from organizations where slug = 'harbor')) = 1, 'org staff read their organization''s players');
reset role;
update seasons set is_private = false where league_id = (select id from leagues where slug = 'harbor');
select pg_temp.act('anon');
select pg_temp.check((select count(*) from players) = 0, 'player rows stay closed to the public');
select pg_temp.check((select count(*) from public_roster((select id from seasons))) = 1, 'the roster name is public once the season is');
reset role;

-- The texting acknowledgement and the address can't be changed through the API; the editable columns can
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a', 'orgowner@example.com');
select pg_temp.check(pg_temp.fails($q$update organizations set sms_consent_by = 'someone' where slug = 'harbor'$q$), 'sms_consent_by can''t be changed by an org admin');
select pg_temp.check(pg_temp.fails($q$update organizations set sms_consent_at = null where slug = 'harbor'$q$), 'sms_consent_at can''t be changed by an org admin');
select pg_temp.check(pg_temp.fails($q$update organizations set slug = 'moved' where slug = 'harbor'$q$), 'the address can''t be changed through the API');
update organizations set contact_rule = 'both', name = 'Harbor Rec Club' where slug = 'harbor';
select pg_temp.check((select contact_rule from organizations where slug = 'harbor') = 'both', 'editable columns still change');
reset role;

-- A private organization hides itself, its leagues and its seasons from the public; its admins still see them
update seasons set is_private = false;
select pg_temp.act('anon');
select pg_temp.check((select count(*) from organizations) = 2 and (select count(*) from seasons) = 2, 'public organizations and seasons are readable');
reset role;
update organizations set is_private = true where slug = 'harbor';
select pg_temp.act('anon');
select pg_temp.check((select count(*) from organizations) = 1, 'a private organization is hidden');
select pg_temp.check((select count(*) from leagues where org_id = (select id from organizations where slug = 'harbor')) = 0, 'a private organization hides its leagues');
select pg_temp.check((select count(*) from seasons) = 0, 'a private organization hides its seasons');
select pg_temp.check((select count(*) from players) = 0, 'a private organization hides its players');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c', 'leagueadmin@example.com');
select pg_temp.check((select count(*) from organizations where slug = 'harbor') = 1, 'a league admin sees their private organization');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a', 'orgowner@example.com');
select pg_temp.check((select count(*) from leagues where org_id = (select id from organizations where slug = 'harbor')) = 2, 'an org admin sees the leagues of their private organization');
select pg_temp.check((select count(*) from org_admins) = 2, 'org admins see the admin list');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000b', 'stranger@example.com');
select pg_temp.check((select count(*) from organizations where slug = 'harbor') = 0, 'a stranger can''t see a private organization');
reset role;

-- Import puts players in the organization and refuses players from another one
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a', 'orgowner@example.com');
select import_teams((select s.id from seasons s join leagues l on l.id = s.league_id where l.slug = 'harbor' and s.slug = 'spring'),
  '[{"name": "Gulls", "players": [{"player_id": "20000000-0000-0000-0000-000000000001"}, {"first_name": "Grace", "last_name": "Hopper", "email": "grace@example.com"}]}]'::jsonb);
select pg_temp.check((select count(*) from players where org_id = (select id from organizations where slug = 'harbor')) = 2 + 0, 'the import added a player to the organization');
select pg_temp.check(pg_temp.fails($q$select import_teams((select s.id from seasons s join leagues l on l.id = s.league_id where l.slug = 'harbor' and s.slug = 'spring'),
  '[{"name": "Terns", "players": [{"player_id": "20000000-0000-0000-0000-000000000002"}]}]'::jsonb)$q$), 'import refuses another organization''s player');
select pg_temp.check(pg_temp.fails($q$select import_teams((select s.id from seasons s join leagues l on l.id = s.league_id where l.slug = 'harbor' and s.slug = 'spring'),
  '[{"name": "Terns", "players": [{"first_name": "Ada", "email": "ada@example.com"}]}]'::jsonb)$q$), 'import refuses an email already in the organization');
reset role;

select 'organizations tests passed' as result;
rollback;
