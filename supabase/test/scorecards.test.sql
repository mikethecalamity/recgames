-- Scorecards: links for one night, when they expire, claiming a send once, and who may do what. Rolled back at the end.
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
  ('00000000-0000-0000-0000-0000000000c1', 'cardowner@example.com'),
  ('00000000-0000-0000-0000-0000000000c2', 'cardother@example.com');
select pg_temp.act('service_role');
select create_organization('Heron Rec', 'heron', '00000000-0000-0000-0000-0000000000c1', 'x');
select create_organization('Moss Club', 'moss', '00000000-0000-0000-0000-0000000000c2', 'x');
select create_season((select id from leagues where slug = 'heron'), 'Spring', 'spring', '2027-03-01', null);
reset role;
create temp table ids as
  select e.id as event, e.season_id as season, l.id as league, l.org_id as org
  from events e join leagues l on l.id = e.league_id where l.slug = 'heron';
grant select on ids to anon, authenticated, service_role;
select pg_temp.check(
  (select (scorecard_lead, scorecard_refs, scorecard_days, scorecard_remind) = (15, 'night', 7, 18) from leagues where slug = 'heron'), 'the defaults');
select pg_temp.check((select not scorecards_auto from events where id = (select event from ids)), 'sending starts off');
savepoint league_switch;
update leagues set scorecards_auto = true;
select create_season(id, 'Next', 'next', null, null) from leagues limit 1;
select pg_temp.check((select scorecards_auto from events where name = 'Next'), 'or on, when the league has it on');
rollback to savepoint league_switch;

insert into teams (id, season_id, name) select '41000000-0000-0000-0000-0000000000b1', season, 'Kites' from ids;
insert into teams (id, season_id, name) select '41000000-0000-0000-0000-0000000000b2', season, 'Terns' from ids;
insert into players (id, org_id, slug, first_name, last_name)
  select ('51000000-0000-0000-0000-0000000000c' || n)::uuid, org, 'p' || n, 'Player', n::text from ids, generate_series(1, 4) n;
insert into team_players (team_id, season_id, player_id, is_captain)
  select '41000000-0000-0000-0000-0000000000b1'::uuid, season, '51000000-0000-0000-0000-0000000000c1'::uuid, true from ids
  union all select '41000000-0000-0000-0000-0000000000b2', season, '51000000-0000-0000-0000-0000000000c2', false from ids;
insert into officials (id, org_id, player_id) select '61000000-0000-0000-0000-0000000000d1', org, '51000000-0000-0000-0000-0000000000c3' from ids;
-- Two nights (Tuesdays either side of the clocks going forward on March 14, 2027); two games on the first
insert into matches (id, event_id, home_team_id, away_team_id, format, sets, starts_at)
  select v.id::uuid, ids.event, '41000000-0000-0000-0000-0000000000b1', '41000000-0000-0000-0000-0000000000b2', 'fixed', 1, v.at::timestamptz
  from ids, (values ('71000000-0000-0000-0000-0000000000a1', '2027-03-09 23:30+00'),
                    ('71000000-0000-0000-0000-0000000000a2', '2027-03-10 00:30+00'),
                    ('71000000-0000-0000-0000-0000000000a3', '2027-03-16 22:30+00')) v(id, at);
create function pg_temp.link(p_player uuid, p_official uuid, p_night date, p_match uuid, p_token text, p_replace boolean default false)
returns text language sql as $$
  select public.scorecard_link((select event from ids), p_player, p_official, p_night, p_match, p_token, p_replace);
$$;

-- One link per person per night, the team from the roster; expiry at the end of the 7th day after, in New York
select pg_temp.act('service_role');
select pg_temp.check(pg_temp.link('51000000-0000-0000-0000-0000000000c1', null, '2027-03-09', null, 'night-one-token-0000000000')
  = 'night-one-token-0000000000', 'made');
select pg_temp.check(pg_temp.link('51000000-0000-0000-0000-0000000000c1', null, '2027-03-09', null, 'another-token-00000000000')
  = 'night-one-token-0000000000', 'the same one again');
select pg_temp.check(pg_temp.link(null, '61000000-0000-0000-0000-0000000000d1', '2027-03-09', '71000000-0000-0000-0000-0000000000a2',
  'ref-game-token-00000000000') = 'ref-game-token-00000000000', 'a per-game ref link');
select pg_temp.err($q$select pg_temp.link('51000000-0000-0000-0000-0000000000c4', null, '2027-03-09', null, 'x-token-000000000000000000')$q$,
  '%Not on a team%');
select pg_temp.err($q$select pg_temp.link('51000000-0000-0000-0000-0000000000c1', null, '2027-03-09',
  '71000000-0000-0000-0000-0000000000a1', 'x-token-000000000000000000')$q$, '%Bad link%');
reset role;
select pg_temp.check((select kind = 'captain' and team_id = '41000000-0000-0000-0000-0000000000b1'
  and expires_at = '2027-03-17 00:00 America/New_York'::timestamptz from access_links where token = 'night-one-token-0000000000'),
  'captain, their team, and seven days across daylight saving');

-- A player's link saves and disputes its night's games only; a ref's covers the season
select pg_temp.act('service_role');
select save_match_result('71000000-0000-0000-0000-0000000000a1', '[{"home":25,"away":20}]', 'final', null, 'entered',
  '41000000-0000-0000-0000-0000000000b1', (select id from access_links where token = 'night-one-token-0000000000'));
select pg_temp.err($q$select save_match_result('71000000-0000-0000-0000-0000000000a3', '[{"home":25,"away":20}]', 'final', null, 'entered',
  '41000000-0000-0000-0000-0000000000b1', (select id from access_links where token = 'night-one-token-0000000000'))$q$,
  '%link isn''t working%');
select pg_temp.err($q$select open_score_dispute('71000000-0000-0000-0000-0000000000a3', '[]', null, 'x', null, null,
  (select id from access_links where token = 'night-one-token-0000000000'), null)$q$, '%link isn''t working%');
reset role;

-- Changing the days moves links that haven't expired; an expired one stays expired
insert into access_links (token, kind, event_id, team_id, player_id, plays_on, expires_at)
  select 'expired-token-000000000000', 'player', event, '41000000-0000-0000-0000-0000000000b2', '51000000-0000-0000-0000-0000000000c2',
    '2027-03-09', now() - interval '1 day' from ids;
update leagues set scorecard_days = 2 where id = (select league from ids);
select pg_temp.check((select expires_at = '2027-03-12 00:00 America/New_York'::timestamptz from access_links
  where token = 'night-one-token-0000000000'), 'the league''s days apply');
update events set scorecard_days = 10 where id = (select event from ids);
select pg_temp.check((select expires_at = '2027-03-20 00:00 America/New_York'::timestamptz from access_links
  where token = 'night-one-token-0000000000'), 'the season''s days win');
select pg_temp.check((select expires_at < now() from access_links where token = 'expired-token-000000000000'), 'expired stays expired');
select pg_temp.act('service_role');
select pg_temp.err($q$select save_match_result('71000000-0000-0000-0000-0000000000a1', '[{"home":25,"away":20}]', 'final', null, 'confirmed',
  '41000000-0000-0000-0000-0000000000b1', (select id from access_links where token = 'expired-token-000000000000'))$q$,
  '%link isn''t working%');
-- An expired one is replaced
select pg_temp.check(pg_temp.link('51000000-0000-0000-0000-0000000000c2', null, '2027-03-09', null, 'renewed-token-000000000000')
  = 'renewed-token-000000000000', 'renewed');
reset role;
-- A turned-off one isn't, unless an admin asks
update access_links set revoked_at = now() where token = 'renewed-token-000000000000';
select pg_temp.act('service_role');
select pg_temp.check(pg_temp.link('51000000-0000-0000-0000-0000000000c2', null, '2027-03-09', null, 'sneaky-token-0000000000000') is null,
  'stays off');
select pg_temp.check(pg_temp.link('51000000-0000-0000-0000-0000000000c2', null, '2027-03-09', null, 'asked-token-00000000000000', true)
  = 'asked-token-00000000000000', 'the admin asked');

-- A send is claimed once; nothing while the switch is off
create function pg_temp.claim(p_game text default '', p_kind text default 'team') returns uuid language sql as $$
  select public.claim_scorecard((select event from ids), '51000000-0000-0000-0000-0000000000c1', p_kind, '2027-03-09', p_game);
$$;
select pg_temp.check(pg_temp.claim() is null, 'off: nothing to claim');
reset role;
update events set scorecards_auto = true where id = (select event from ids);
select pg_temp.act('service_role');
select pg_temp.check(pg_temp.claim() is not null, 'claimed');
select pg_temp.check(pg_temp.claim() is null, 'not twice, even while sending');
update scorecard_sends set status = 'failed';
select pg_temp.check(pg_temp.claim() is not null, 'a failed one is retried');
update scorecard_sends set status = 'failed';
select pg_temp.check(pg_temp.claim() is not null, 'and once more');
update scorecard_sends set status = 'failed';
select pg_temp.check(pg_temp.claim() is null, 'three tries in all');
update scorecard_sends set status = 'sent';
select pg_temp.check(pg_temp.claim() is null, 'sent is sent');
update scorecard_sends set status = 'unknown', attempts = 1;
select pg_temp.check(pg_temp.claim() is null, 'one that may have gone is never sent again');
select pg_temp.check(pg_temp.claim('', 'remind_team') is not null and pg_temp.claim('', 'remind_team') is null, 'its reminder is claimed apart, once');
delete from scorecard_sends where kind = 'remind_team';
update scorecard_sends set status = 'sending';
select release_scorecard((select id from scorecard_sends));
select pg_temp.check((select status = 'failed' and attempts = 0 from scorecard_sends), 'too fast: not a try');
select pg_temp.check(pg_temp.claim() is not null, 'and claimed again');
update scorecard_sends set status = 'sent';

-- A ref sent the night's card isn't sent per-game ones after the setting changes (and the other way round)
select pg_temp.check(pg_temp.claim('', 'ref') is not null, 'the night''s card');
select pg_temp.check(pg_temp.claim('a:b#1', 'ref') is null, 'no per-game one after it');
update scorecard_sends set status = 'failed' where kind = 'ref';
select pg_temp.check(pg_temp.claim('a:b#1', 'ref') is not null, 'unless the night''s card failed');
select pg_temp.check(pg_temp.claim('a:b#2', 'ref') is not null, 'the other game');
select pg_temp.check(pg_temp.claim('', 'ref') is null, 'no night card after per-game ones');
select pg_temp.check(pg_temp.claim('a:b#1', 'ref') is null, 'the same two teams again: not twice, whatever the match''s id');
reset role;
delete from scorecard_sends where kind = 'ref';

delete from matches where id = '71000000-0000-0000-0000-0000000000a2';
select pg_temp.check((select private.link_covers(id, '71000000-0000-0000-0000-0000000000a3')
  from access_links where token = 'ref-game-token-00000000000'), 'a ref''s link covers another night');

-- Merging players moves what they were sent; where both had one, the sent one stays
insert into scorecard_sends (event_id, player_id, kind, plays_on, status)
  select event, '51000000-0000-0000-0000-0000000000c4', 'team', d::date, s from ids,
    (values ('2027-03-09', 'failed'), ('2027-03-16', 'sent')) v(d, s);
insert into scorecard_sends (event_id, player_id, kind, plays_on, status)
  select event, '51000000-0000-0000-0000-0000000000c1', 'team', '2027-03-16', 'failed' from ids;
select pg_temp.act('service_role');
select merge_players('51000000-0000-0000-0000-0000000000c1', '51000000-0000-0000-0000-0000000000c4');
reset role;
select pg_temp.check((select string_agg(plays_on || ' ' || status, ', ' order by plays_on) from scorecard_sends
  where player_id = '51000000-0000-0000-0000-0000000000c1') = '2027-03-09 sent, 2027-03-16 sent', 'the sent ones are kept');
select pg_temp.check((select count(*) from scorecard_sends) = 2, 'and nothing else');
delete from scorecard_sends where plays_on = '2027-03-16';

-- How they're sent: the settings, and claims per channel
select pg_temp.check((select scorecard_channel = 'text' from leagues where id = (select league from ids))
  and (select scorecard_channel is null from events where id = (select event from ids)), 'text unless changed');
select pg_temp.err($q$update leagues set scorecard_channel = 'pigeon'$q$, '%check constraint%');
update seasons set archived_at = null where id = (select season from ids);
delete from scorecard_sends;
create function pg_temp.way(p_channel text, p_both boolean default false) returns uuid language sql as $$
  select public.claim_scorecard((select event from ids), '51000000-0000-0000-0000-0000000000c1', 'team', '2027-03-09', '',
    p_channel, p_both);
$$;
select pg_temp.act('service_role');
select pg_temp.check(pg_temp.way('text', true) is not null, 'both: the text');
select pg_temp.check(pg_temp.way('email', true) is not null, 'both: the email, while the text is still under way');
select pg_temp.check(pg_temp.way('text', true) is null and pg_temp.way('email', true) is null, 'each once');
update scorecard_sends set status = case channel when 'text' then 'unknown' else 'failed' end;
select pg_temp.check(pg_temp.way('text', true) is null, 'an unknown text is never resent');
select pg_temp.check(pg_temp.way('email', true) is not null, 'the failed email is retried');
update scorecard_sends set status = 'failed' where channel = 'email';
select pg_temp.check(pg_temp.way('email') is null, 'the setting left Both: the text was their card');
-- Text, then changed to Both or Email: nothing more that night
delete from scorecard_sends;
select pg_temp.check(pg_temp.way('text') is not null, 'the text');
update scorecard_sends set status = 'sent';
select pg_temp.check(pg_temp.way('email') is null and pg_temp.way('email', true) is null and pg_temp.way('text', true) is null,
  'changed after it went');
update scorecard_sends set status = 'failed';
select pg_temp.check(pg_temp.way('email') is not null, 'a text that never went leaves the email open');
-- The app from before this claims with no channel: it counts against the row that's there, and a sent one stays done
delete from scorecard_sends;
select pg_temp.check(pg_temp.way('text') is not null, 'a text');
update scorecard_sends set status = 'failed';
select pg_temp.check(pg_temp.claim() is not null, 'the older app retries');
select pg_temp.check((select count(*) = 1 and max(attempts) = 2 from scorecard_sends), 'the same row');
update scorecard_sends set status = 'sent';
select pg_temp.check(pg_temp.claim() is null and pg_temp.way('email') is null, 'sent is sent');
reset role;
-- Merging keeps one row per channel
delete from scorecard_sends;
insert into players (id, org_id, slug, first_name, last_name) select '51000000-0000-0000-0000-0000000000c5', org, 'p5', 'Player', '5' from ids;
insert into scorecard_sends (event_id, player_id, kind, plays_on, status, channel)
  select event, p::uuid, 'team', '2027-03-09', s, c from ids,
    (values ('51000000-0000-0000-0000-0000000000c1', 'failed', 'text'), ('51000000-0000-0000-0000-0000000000c5', 'sent', 'text'),
            ('51000000-0000-0000-0000-0000000000c5', 'sent', 'email')) v(p, s, c);
select pg_temp.act('service_role');
select merge_players('51000000-0000-0000-0000-0000000000c1', '51000000-0000-0000-0000-0000000000c5');
reset role;
select pg_temp.check((select string_agg(channel || ' ' || status, ', ' order by channel) from scorecard_sends
  where player_id = '51000000-0000-0000-0000-0000000000c1') = 'email sent, text sent', 'both halves kept');
delete from scorecard_sends where channel = 'email';

-- A ref the league deactivated: their link stops saving, and no new one is made
insert into league_officials (league_id, official_id, active) select league, '61000000-0000-0000-0000-0000000000d1', false from ids;
select pg_temp.check(not (select private.link_covers(id, '71000000-0000-0000-0000-0000000000a9')
  from access_links where token = 'ref-game-token-00000000000'), 'deactivated: covers nothing');
select pg_temp.act('service_role');
select pg_temp.err($q$select pg_temp.link(null, '61000000-0000-0000-0000-0000000000d1', '2027-03-16', null, 'x-token-000000000000000000')$q$,
  '%Not a ref%');
reset role;

-- Test scorecards: one a minute, ten a day
select pg_temp.act('service_role');
select pg_temp.check(claim_scorecard_test('00000000-0000-0000-0000-0000000000c1'), 'a test');
select pg_temp.check(not claim_scorecard_test('00000000-0000-0000-0000-0000000000c1'), 'not again within a minute');
reset role;
update scorecard_tests set at = now() - interval '2 minutes';
insert into scorecard_tests select '00000000-0000-0000-0000-0000000000c1', now() - interval '1 hour' from generate_series(1, 9);
select pg_temp.act('service_role');
select pg_temp.check(not claim_scorecard_test('00000000-0000-0000-0000-0000000000c1'), 'ten a day');
reset role;
reset role;
update seasons set archived_at = now() where id = (select season from ids);
select pg_temp.act('service_role');
select pg_temp.check(pg_temp.claim('71000000-0000-0000-0000-0000000000a1') is null, 'archived: nothing');
reset role;

-- Only this league's admins read the log; nobody but the server claims or makes links
select pg_temp.act('anon');
select pg_temp.err('select id from scorecard_sends', '%permission denied%');
select pg_temp.err('select pg_temp.claim()', '%permission denied%');
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000c2');
select pg_temp.check((select count(*) from scorecard_sends) = 0, 'another organization sees nothing');
update events set scorecards_auto = false where id = (select event from ids);
reset role;
select pg_temp.check((select scorecards_auto from events where id = (select event from ids)), 'and changes nothing');
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000c1');
select pg_temp.check((select count(*) from scorecard_sends) = 1, 'the admin reads it');
select pg_temp.err($q$update scorecard_sends set status = 'failed'$q$, '%permission denied%');
select pg_temp.err('select pg_temp.claim()', '%permission denied%');
select pg_temp.err($q$select pg_temp.link('51000000-0000-0000-0000-0000000000c1', null, '2027-03-09', null, 'x-token-000000000000000000')$q$,
  '%permission denied%');
update events set scorecard_lead = 5 where id = (select event from ids);
select pg_temp.check((select scorecard_lead = 5 from events where id = (select event from ids)), '5 minutes before');
select pg_temp.err('update events set scorecard_remind = 7', '%events_scorecard_remind_check%');
select pg_temp.err('update events set scorecard_lead = 45', '%events_scorecard_lead_check%');
update leagues set scorecard_lead = 10 where id = (select league from ids);
select pg_temp.err('update leagues set scorecard_lead = 45', '%leagues_scorecard_lead_check%');
update leagues set scorecard_lead = 15 where id = (select league from ids);
update events set scorecards_auto = false, scorecard_lead = 30 where id = (select event from ids);
update leagues set scorecard_refs = 'game' where id = (select league from ids);
reset role;
select pg_temp.check((select not scorecards_auto and scorecard_lead = 30 from events where id = (select event from ids))
  and (select scorecard_refs = 'game' from leagues where id = (select league from ids)), 'the admin changes the settings');

-- Whether the timer has anything to call the site for (scorecards_due)
reset role;
create function pg_temp.ev() returns uuid language sql as $$ select e.id from events e join seasons s on s.id = e.season_id join leagues l on l.id = e.league_id where l.slug = 'heron' limit 1 $$;
create function pg_temp.due(p_at text) returns boolean language sql as $$ select exists (select 1 from scorecards_due(p_at::timestamptz) x where x = pg_temp.ev()) $$;
delete from matches where event_id = pg_temp.ev();
update seasons set archived_at = null where id = (select season_id from events where id = pg_temp.ev());
update leagues set timezone = 'America/New_York', scorecard_lead = 15, scorecard_remind = 18 where slug = 'heron';
update events set scorecards_auto = true, scorecard_lead = null, scorecard_remind = null where id = pg_temp.ev();
insert into teams (season_id, name) select e.season_id, n from events e, unnest(array['Due A', 'Due B']) n where e.id = pg_temp.ev();
insert into matches (event_id, starts_at, home_team_id, away_team_id) select pg_temp.ev(), '2027-04-06 18:30-04', a.id, b.id from teams a, teams b where a.name = 'Due A' and b.name = 'Due B';
select pg_temp.act('service_role');
select pg_temp.check(not pg_temp.due('2027-04-06 12:00-04') and not pg_temp.due('2027-04-06 18:10-04'), 'quiet before a scorecard is due');
select pg_temp.check(pg_temp.due('2027-04-06 18:15-04') and pg_temp.due('2027-04-06 18:32-04') and pg_temp.due('2027-04-06 20:15-04'), 'from 15 minutes before, up to two hours late');
select pg_temp.check(not pg_temp.due('2027-04-06 21:00-04'), 'then quiet');
select pg_temp.check(pg_temp.due('2027-04-07 12:30-04') and pg_temp.due('2027-04-07 14:29-04') and not pg_temp.due('2027-04-07 15:00-04'), 'the reminder, 18 hours after');
reset role;
update events set scorecard_remind = 6 where id = pg_temp.ev();
select pg_temp.check(not pg_temp.due('2027-04-07 00:30-04') and pg_temp.due('2027-04-07 08:00-04'), 'a reminder due at night waits for 8 AM');
update matches set status = 'final', result_status = 'confirmed' where event_id = pg_temp.ev();
select pg_temp.check(not pg_temp.due('2027-04-06 18:15-04') and not pg_temp.due('2027-04-07 08:00-04'), 'nothing once it has its score');
update matches set status = 'scheduled', result_status = 'none' where event_id = pg_temp.ev();
update events set scorecards_auto = false where id = pg_temp.ev();
select pg_temp.check(not pg_temp.due('2027-04-06 18:15-04'), 'nothing with scorecards off');
select pg_temp.act('authenticated', '00000000-0000-0000-0000-0000000000c1');
select pg_temp.err('select scorecards_due()', '%permission denied%');
-- An unknown time zone would break the check for every league
select pg_temp.err($$update leagues set timezone = 'Nowhere/Land' where slug = 'heron'$$, '%time zone%');
reset role;
rollback;
