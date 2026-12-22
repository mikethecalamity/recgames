-- Scores: who may read and write disputes and links, decide_dispute, and link saves racing. Rolled back at the end.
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
  ('00000000-0000-0000-0000-0000000000a2', 'stranger@example.com'),
  ('00000000-0000-0000-0000-0000000000a3', 'kidsadmin@example.com'),
  ('00000000-0000-0000-0000-0000000000a4', 'otherorg@example.com'),
  ('00000000-0000-0000-0000-0000000000a5', 'leagueadmin@example.com');

select pg_temp.act('service_role');
select create_organization('Gull Rec', 'gull', '00000000-0000-0000-0000-0000000000a1', 'x');
select create_organization('Elm Club', 'elm', '00000000-0000-0000-0000-0000000000a4', 'x');
update organizations set multiple_leagues = true where slug = 'gull';
select create_league((select id from organizations where slug = 'gull'), 'Juniors', 'juniors');
reset role;
insert into league_admins (league_id, user_id, role) select id, '00000000-0000-0000-0000-0000000000a3', 'owner' from leagues where slug = 'juniors';
insert into league_admins (league_id, user_id, role) select id, '00000000-0000-0000-0000-0000000000a5', 'admin' from leagues where slug = 'gull';
select pg_temp.check((select score_entry from leagues where slug = 'gull') = '{captains}', 'captains enter scores by default');
select pg_temp.err($q$update leagues set score_entry = '{}'$q$, '%check constraint%');
select pg_temp.err($q$update leagues set score_entry = '{fans}'$q$, '%check constraint%');
update leagues set score_entry = '{refs,coaches,captains,players}' where slug = 'gull';

select pg_temp.act('service_role');
select create_season((select id from leagues where slug = 'gull'), 'Fall', 'fall', '2026-09-01', null);
reset role;
create temp table ids as select e.id as event, e.season_id as season, l.org_id as org from events e join leagues l on l.id = e.league_id where l.slug = 'gull';
grant select on ids to anon, authenticated, service_role;
insert into teams (id, season_id, name) select '40000000-0000-0000-0000-0000000000b1', season, 'Kites' from ids;
insert into teams (id, season_id, name) select '40000000-0000-0000-0000-0000000000b2', season, 'Terns' from ids;
insert into players (id, org_id, slug, first_name, last_name)
  select ('50000000-0000-0000-0000-0000000000c' || n)::uuid, org, 'p' || n, 'Player', n::text from ids, generate_series(1, 4) n;
insert into team_players (team_id, season_id, player_id, is_captain)
  select '40000000-0000-0000-0000-0000000000b1'::uuid, season, '50000000-0000-0000-0000-0000000000c1'::uuid, true from ids
  union all select '40000000-0000-0000-0000-0000000000b2', season, '50000000-0000-0000-0000-0000000000c2', true from ids;
insert into officials (id, org_id, player_id) select '60000000-0000-0000-0000-0000000000d1', org, '50000000-0000-0000-0000-0000000000c3' from ids;
insert into matches (id, event_id, home_team_id, away_team_id, format, sets)
  select ('70000000-0000-0000-0000-0000000000e' || n)::uuid, event, '40000000-0000-0000-0000-0000000000b1',
    '40000000-0000-0000-0000-0000000000b2', 'fixed', 1
  from ids, generate_series(1, 3) n;
-- A playoff pair: the winner of the first moves into the second
insert into brackets (id, event_id, key, name) select '80000000-0000-0000-0000-0000000000f1', event, 'finals', 'Finals' from ids;
insert into matches (id, event_id, home_team_id, away_team_id, format, sets, bracket_id, bracket_key)
  select '70000000-0000-0000-0000-0000000000e4'::uuid, event, '40000000-0000-0000-0000-0000000000b1'::uuid, '40000000-0000-0000-0000-0000000000b2'::uuid,
    'best_of', 1, '80000000-0000-0000-0000-0000000000f1'::uuid, 'finals:W1-1' from ids
  ;
insert into matches (id, event_id, home_team_id, away_team_id, format, sets, bracket_id, bracket_key)
  select '70000000-0000-0000-0000-0000000000e5', event, null, '40000000-0000-0000-0000-0000000000b2',
    'best_of', 1, '80000000-0000-0000-0000-0000000000f1', 'finals:W2-1' from ids;
update matches set winner_to = '70000000-0000-0000-0000-0000000000e5', winner_to_side = 'home' where id = '70000000-0000-0000-0000-0000000000e4';

-- Links: one live per person and night, made by the server only
update matches set starts_at = '2026-09-08 23:00+00';
select pg_temp.act('service_role');
insert into access_links (id, token, kind, event_id, team_id, player_id, plays_on)
  select '90000000-0000-0000-0000-000000000001', 'kites-captain-token-000000', 'captain', event,
    '40000000-0000-0000-0000-0000000000b1', '50000000-0000-0000-0000-0000000000c1', '2026-09-08' from ids
  ;
insert into access_links (id, token, kind, event_id, team_id, player_id, plays_on)
  select '90000000-0000-0000-0000-000000000002', 'terns-captain-token-000000', 'captain', event,
    '40000000-0000-0000-0000-0000000000b2', '50000000-0000-0000-0000-0000000000c2', '2026-09-08' from ids;
insert into access_links (id, token, kind, event_id, official_id, plays_on)
  select '90000000-0000-0000-0000-000000000003', 'ref-season-token-000000000', 'ref', event, '60000000-0000-0000-0000-0000000000d1', '2026-09-08' from ids;
select pg_temp.err($q$insert into access_links (token, kind, event_id, team_id, player_id, plays_on)
  select 'second-live-token-00000000', 'captain', event, '40000000-0000-0000-0000-0000000000b1', '50000000-0000-0000-0000-0000000000c1', '2026-09-08' from ids$q$,
  '%access_links_live_player%');
select pg_temp.err($q$insert into access_links (token, kind, event_id, official_id, plays_on)
  select 'second-ref-token-000000000', 'ref', event, '60000000-0000-0000-0000-0000000000d1', '2026-09-08' from ids$q$, '%access_links_live_ref%');
reset role;

-- Racing: both teams enter at once. The first wins; the second is told to check it.
select pg_temp.act('service_role');
select save_match_result('70000000-0000-0000-0000-0000000000e1', '[{"home":25,"away":20}]', 'final', null, 'entered',
  '40000000-0000-0000-0000-0000000000b1', '90000000-0000-0000-0000-000000000001');
select pg_temp.err($q$select save_match_result('70000000-0000-0000-0000-0000000000e1', '[{"home":20,"away":25}]', 'final', null, 'entered',
  '40000000-0000-0000-0000-0000000000b2', '90000000-0000-0000-0000-000000000002')$q$, '%other team just entered%');
-- The entering team fixes its own; the other team's confirm of the old numbers is then refused
select save_match_result('70000000-0000-0000-0000-0000000000e1', '[{"home":25,"away":22}]', 'final', null, 'entered',
  '40000000-0000-0000-0000-0000000000b1', '90000000-0000-0000-0000-000000000001');
select pg_temp.err($q$select save_match_result('70000000-0000-0000-0000-0000000000e1', '[{"home":25,"away":20}]', 'final', null, 'confirmed',
  '40000000-0000-0000-0000-0000000000b1', '90000000-0000-0000-0000-000000000002')$q$, '%score changed%');
-- A team can't confirm its own
select pg_temp.err($q$select save_match_result('70000000-0000-0000-0000-0000000000e1', '[{"home":25,"away":22}]', 'final', null, 'confirmed',
  '40000000-0000-0000-0000-0000000000b1', '90000000-0000-0000-0000-000000000001')$q$, '%link isn''t working%');
select save_match_result('70000000-0000-0000-0000-0000000000e1', '[{"home":25,"away":22}]', 'final', null, 'confirmed',
  '40000000-0000-0000-0000-0000000000b1', '90000000-0000-0000-0000-000000000002');
select pg_temp.check((select result_status = 'confirmed' from matches where id = '70000000-0000-0000-0000-0000000000e1'), 'confirmed');
select pg_temp.err($q$select save_match_result('70000000-0000-0000-0000-0000000000e1', '[{"home":25,"away":1}]', 'final', null, 'entered',
  '40000000-0000-0000-0000-0000000000b1', '90000000-0000-0000-0000-000000000001')$q$, '%is confirmed%');
select pg_temp.err($q$select save_match_result('70000000-0000-0000-0000-0000000000e1', '[{"home":25,"away":1}]', 'final', null, 'confirmed',
  null, '90000000-0000-0000-0000-000000000003')$q$, '%is confirmed%');
select pg_temp.err($q$select save_match_result('70000000-0000-0000-0000-0000000000e2', null, 'cancelled', null, 'confirmed',
  null, '90000000-0000-0000-0000-000000000003')$q$, '%Only an admin%');
-- A ref fixes their own, not a team's confirmed one
select save_match_result('70000000-0000-0000-0000-0000000000e2', '[{"home":25,"away":20}]', 'final', null, 'confirmed', null,
  '90000000-0000-0000-0000-000000000003');
select save_match_result('70000000-0000-0000-0000-0000000000e2', '[{"home":25,"away":21}]', 'final', null, 'confirmed', null,
  '90000000-0000-0000-0000-000000000003');
reset role;

-- Disputes: the server writes them; only this league's admins (and the organization's) read them
select pg_temp.act('service_role');
insert into score_disputes (id, match_id, sets, name, link_id) values
  ('a0000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-0000000000e3', '[{"home":20,"away":25}]', 'Player 2', '90000000-0000-0000-0000-000000000002');
-- A dispute from a link freezes the score for links
select pg_temp.err($q$select save_match_result('70000000-0000-0000-0000-0000000000e3', '[{"home":25,"away":1}]', 'final', null, 'entered',
  '40000000-0000-0000-0000-0000000000b1', '90000000-0000-0000-0000-000000000001')$q$, '%admin is checking%');
reset role;

select pg_temp.act('anon');
select pg_temp.err('select * from score_disputes', '%permission denied%');
select pg_temp.err($q$insert into score_disputes (match_id, sets, name) values ('70000000-0000-0000-0000-0000000000e3', '[]', 'x')$q$, '%permission denied%');
select pg_temp.err($q$select decide_dispute('a0000000-0000-0000-0000-000000000001', true)$q$, '%permission denied%');
select pg_temp.err('select id from access_links', '%permission denied%');
select pg_temp.err($q$update access_links set revoked_at = now()$q$, '%permission denied%');
reset role;

do $$
declare
  who uuid;
begin
  foreach who in array array['00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a3',
                             '00000000-0000-0000-0000-0000000000a4']::uuid[] loop
    perform pg_temp.act('authenticated', who);
    perform pg_temp.check((select count(id) from score_disputes) = 0, 'no disputes for ' || who);
    perform pg_temp.check((select count(id) from access_links) = 0, 'no links for ' || who);
    perform pg_temp.err($q$select open_score_dispute('70000000-0000-0000-0000-0000000000e3', '[]', null, 'x', null, null, null, 'k')$q$,
      '%permission denied%');
    perform pg_temp.err($q$select claim_check_notice('70000000-0000-0000-0000-0000000000e3')$q$, '%permission denied%');
    update access_links set revoked_at = now();
    perform pg_temp.err($q$select decide_dispute('a0000000-0000-0000-0000-000000000001', true)$q$, '%Only league admins%');
    perform pg_temp.err($q$select decide_dispute('a0000000-0000-0000-0000-000000000001', false)$q$, '%Only league admins%');
    perform pg_temp.err($q$update score_disputes set status = 'approved'$q$, '%permission denied%');
    reset role;
  end loop;
end;
$$;
select pg_temp.check((select count(*) from access_links where revoked_at is not null) = 0, 'outsiders turned nothing off');

-- A league admin reads, but can't write disputes or make or repoint links
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a5');
select pg_temp.check((select count(id) from score_disputes) = 1 and (select count(id) from access_links) = 3, 'the league admin reads both');
select pg_temp.err('select sender_key from score_disputes', '%permission denied%');
select pg_temp.err('select * from score_disputes', '%permission denied%');
select pg_temp.err('select token from access_links', '%permission denied%');
select pg_temp.err('select * from access_links', '%permission denied%');
select pg_temp.err($q$insert into score_disputes (match_id, sets, name) values ('70000000-0000-0000-0000-0000000000e3', '[]', 'x')$q$, '%permission denied%');
select pg_temp.err($q$update score_disputes set status = 'denied'$q$, '%permission denied%');
select pg_temp.err($q$update access_links set token = 'repointed-token-0000000000'$q$, '%permission denied%');
select pg_temp.err($q$insert into access_links (token, kind, event_id, official_id)
  select 'admin-made-token-000000000', 'ref', event, '60000000-0000-0000-0000-0000000000d1' from ids$q$, '%permission denied%');
select decide_dispute('a0000000-0000-0000-0000-000000000001', true);
select pg_temp.check((select result_status = 'confirmed' and away_points = 25 and status = 'final'
  from matches where id = '70000000-0000-0000-0000-0000000000e3'), 'approving saves the new score as confirmed');
select pg_temp.err($q$select decide_dispute('a0000000-0000-0000-0000-000000000001', false)$q$, '%already decided%');
reset role;

-- Approving what would change who moved on, after the next game has a score: refused, still open
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a1');
select save_match_result('70000000-0000-0000-0000-0000000000e4', '[{"home":25,"away":20}]');
select save_match_result('70000000-0000-0000-0000-0000000000e5', '[{"home":25,"away":20}]');
reset role;
select pg_temp.act('service_role');
insert into score_disputes (id, match_id, sets, name) values
  ('a0000000-0000-0000-0000-000000000002', '70000000-0000-0000-0000-0000000000e4', '[{"home":20,"away":25}]', 'A fan');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a1');
select pg_temp.err($q$select decide_dispute('a0000000-0000-0000-0000-000000000002', true)$q$, '%next playoff game%');
select pg_temp.check((select status = 'open' from score_disputes where id = 'a0000000-0000-0000-0000-000000000002'), 'it stays open');
select pg_temp.check((select home_points = 25 from matches where id = '70000000-0000-0000-0000-0000000000e4'), 'the score is unchanged');
update access_links set revoked_at = now() where id = '90000000-0000-0000-0000-000000000002';
-- Turning a link off is final
select pg_temp.err($q$update access_links set revoked_at = null where id = '90000000-0000-0000-0000-000000000002'$q$, '%stays off%');
select set_season_archived((select season from ids), true);
select pg_temp.err($q$select decide_dispute('a0000000-0000-0000-0000-000000000002', true)$q$, '%Unarchive%');
select decide_dispute('a0000000-0000-0000-0000-000000000002', false);
reset role;

-- A dispute whose score (or teams) changed since it was sent can't be approved over the newer one
select pg_temp.act('service_role');
select pg_temp.err($q$update access_links set revoked_at = null where id = '90000000-0000-0000-0000-000000000002'$q$, '%stays off%');
reset role;
update seasons set archived_at = null;
select pg_temp.act('service_role');
insert into score_disputes (id, match_id, sets, name) values
  ('a0000000-0000-0000-0000-000000000003', '70000000-0000-0000-0000-0000000000e2', '[{"home":1,"away":25}]', 'A fan'),
  ('a0000000-0000-0000-0000-000000000004', '70000000-0000-0000-0000-0000000000e3', '[{"home":1,"away":25}]', 'A fan');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a1');
select save_match_result('70000000-0000-0000-0000-0000000000e2', '[{"home":25,"away":9}]');
select pg_temp.err($q$select decide_dispute('a0000000-0000-0000-0000-000000000003', true)$q$, '%score changed since%');
select pg_temp.check((select away_points = 9 from matches where id = '70000000-0000-0000-0000-0000000000e2'), 'the newer score stays');
reset role;
update matches set home_team_id = away_team_id, away_team_id = home_team_id where id = '70000000-0000-0000-0000-0000000000e3';
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000a1');
select pg_temp.err($q$select decide_dispute('a0000000-0000-0000-0000-000000000004', true)$q$, '%teams in this game changed%');
select decide_dispute('a0000000-0000-0000-0000-000000000004', false);
reset role;
update seasons set archived_at = now();

-- One "check this score" notice per match until it stops waiting
select pg_temp.act('service_role');
select pg_temp.check(claim_check_notice('70000000-0000-0000-0000-0000000000e2'), 'the first is sent');
select pg_temp.check(not claim_check_notice('70000000-0000-0000-0000-0000000000e2'), 'not again right away');
reset role;
update score_check_notices set sent_at = now() - interval '4 hours';
select pg_temp.act('service_role');
select pg_temp.check(claim_check_notice('70000000-0000-0000-0000-0000000000e2'), 'again hours later');
reset role;
update matches set result_status = 'entered' where id = '70000000-0000-0000-0000-0000000000e2';
update matches set result_status = 'confirmed' where id = '70000000-0000-0000-0000-0000000000e2';
select pg_temp.check((select count(*) from score_check_notices) = 0, 'confirmed: the next wait starts over');

-- Turned off and archived links can't save
select pg_temp.act('service_role');
select pg_temp.err($q$select save_match_result('70000000-0000-0000-0000-0000000000e2', '[{"home":25,"away":2}]', 'final', null, 'confirmed',
  null, '90000000-0000-0000-0000-000000000003')$q$, '%link isn''t working%');
reset role;
update seasons set archived_at = null;
select pg_temp.act('service_role');
select pg_temp.err($q$select save_match_result('70000000-0000-0000-0000-0000000000e2', '[{"home":25,"away":2}]', 'final', null, 'entered',
  '40000000-0000-0000-0000-0000000000b2', '90000000-0000-0000-0000-000000000002')$q$, '%link isn''t working%');
reset role;

-- 20 open public disputes in a season stop the next one, whoever sends it and whichever game it's about
insert into score_disputes (match_id, sets, name, sender_key)
  select '70000000-0000-0000-0000-0000000000e2', '[]', 'Someone', 'far' || i from generate_series(1, 20) i;
select pg_temp.act('service_role');
select pg_temp.err($q$select open_score_dispute('70000000-0000-0000-0000-0000000000e1', '[]', null, 'x', null, null, null, 'new')$q$, 'Too many');
reset role;

rollback;
