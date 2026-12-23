-- Season and league templates. Rolled back.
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

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@example.com', now()),
  ('00000000-0000-0000-0000-00000000000c', 'kidsadmin@example.com', now()),
  ('00000000-0000-0000-0000-00000000000d', 'otherowner@example.com', now());
insert into organizations (id, slug, name, multiple_leagues) values
  ('a0000000-0000-0000-0000-000000000001', 'sandbar', 'Sandbar Sports', true),
  ('a0000000-0000-0000-0000-000000000002', 'elsewhere', 'Elsewhere', true);
insert into org_admins (org_id, user_id, role) values
  ('a0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner'),
  ('a0000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000d', 'owner');
insert into leagues (id, org_id, slug, name, sport, tiebreakers, scorecard_lead, set_format, sets_per_match, public_last_names, playoffs) values
  ('10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'adults', 'Adults', 'volleyball', '{point_diff}', 60, 'best_of', 5, true, '[]'),
  ('10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000001', 'kids', 'Kids', 'volleyball', '{set_pct}', 15, 'fixed', 3, null, '[]'),
  ('10000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-000000000001', 'hoops', 'Hoops', 'basketball', '{match_pct}', 15, 'fixed', 1, null, '[]'),
  ('10000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000002', 'far', 'Far', 'volleyball', '{set_pct}', 15, 'fixed', 3, null, '[]');
insert into league_admins (league_id, user_id) values ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c');
insert into venues (id, org_id, name) values ('50000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Riverside Park');
insert into league_venues (league_id, venue_id) values ('10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001');
create function pg_temp.lg(n int) returns uuid language sql as $$ select ('10000000-0000-0000-0000-00000000000' || n)::uuid $$;
create function pg_temp.tpl(p_name text) returns uuid language sql as $$ select id from seasons where name = p_name $$;

-- Season templates
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select create_season_template(pg_temp.lg(1), 'Standard', null, null);
update events set scorecard_lead = 30, scorecard_playoffs = 'all', weekdays = '{2}', regular_weeks = 9 where season_id = pg_temp.tpl('Standard');
select pg_temp.check((select is_template and is_private and slug ~ '^template-' from seasons where name = 'Standard'), 'a template is private');
select create_season_template(pg_temp.lg(1), 'Copy', pg_temp.tpl('Standard'), null);
select pg_temp.check((select e.scorecard_lead = 30 and e.weekdays = '{2}' and s.is_template from events e join seasons s on s.id = e.season_id where s.name = 'Copy'),
  'a template can come from another');
select pg_temp.check(pg_temp.fails($q$update seasons set is_private = false where name = 'Standard'$q$), 'a template can''t be made public');
select pg_temp.check(pg_temp.fails($q$select set_season_archived(pg_temp.tpl('Standard'), true)$q$), 'or archived');
select create_season_from(pg_temp.lg(1), 'Spring', 'spring', null, null, pg_temp.tpl('Standard'), null);
select pg_temp.check((select e.scorecard_lead = 30 and e.scorecard_playoffs = 'all' and e.tiebreakers is null and e.regular_weeks = 9 and not s.is_template
  from events e join seasons s on s.id = e.season_id where s.slug = 'spring'), 'a season from it follows its league where it did');
-- Into another league: what followed the first league comes along
select create_season_from(pg_temp.lg(2), 'Kids spring', 'kids-spring', null, null, pg_temp.tpl('Standard'), '[]');
select pg_temp.check((select e.scorecard_lead = 30 and e.tiebreakers = '{point_diff}' and e.set_format = 'best_of' and e.sets_per_match = 5
    and exists (select 1 from event_venues v where v.event_id = e.id)
  from events e join seasons s on s.id = e.season_id where s.slug = 'kids-spring'), 'another league''s template brings that league''s settings');
select pg_temp.check(pg_temp.fails($q$select create_season_from(pg_temp.lg(3), 'Hoops', 'hoops-1', null, null, pg_temp.tpl('Standard'), null)$q$),
  'not into another sport');
-- A league admin: only from leagues they run, and never sees another league's templates
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c');
select pg_temp.check((select count(*) = 0 from seasons where is_template), 'another league''s templates are hidden');
reset role;
create temp table ids as select pg_temp.tpl('Standard') as standard;
grant select on ids to authenticated;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c');
select pg_temp.check(pg_temp.fails($q$select create_season_from(pg_temp.lg(2), 'X', 'x', null, null, (select standard from ids), null)$q$), 'and can''t be copied');
select pg_temp.check(pg_temp.denied($q$select create_season_template(pg_temp.lg(1), 'Mine', null, null)$q$), 'nor made in another league');
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000d');
select pg_temp.check(pg_temp.fails($q$select create_season_from(pg_temp.lg(4), 'X', 'x', null, null, (select standard from ids), null)$q$), 'nor from another organization');

-- League templates
select pg_temp.check(pg_temp.denied($q$select save_league_template(pg_temp.lg(1), 'Theirs')$q$), 'not another organization''s league');
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c');
select pg_temp.check(pg_temp.denied($q$select save_league_template(pg_temp.lg(2), 'Mine')$q$), 'not for a league admin');
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
select save_league_template(pg_temp.lg(1), 'Weeknights');
update leagues set scorecard_lead = 120, scorecard_playoffs = 'all' where id = pg_temp.lg(1);
select create_league_from('a0000000-0000-0000-0000-000000000001', 'New one', 'new-one', (select id from league_templates));
select pg_temp.check((select (sport, scorecard_lead, set_format::text, sets_per_match, public_last_names, tiebreakers) = ('volleyball', 60, 'best_of', 5, true, '{point_diff}'::text[])
    and not is_main and exists (select 1 from league_venues v where v.league_id = l.id)
  from leagues l where slug = 'new-one'), 'a league from a template has what the league had then');
select create_league_from('a0000000-0000-0000-0000-000000000001', 'New two', 'new-two', pg_temp.lg(1));
select pg_temp.check((select scorecard_lead = 120 and scorecard_playoffs = 'all' from leagues where slug = 'new-two'), 'or straight from a league');
select pg_temp.check(pg_temp.fails($q$select create_league_from('a0000000-0000-0000-0000-000000000001', 'No', 'no', pg_temp.lg(4))$q$)
  and not exists (select 1 from leagues where slug = 'no'), 'not from another organization''s, and nothing is made');
select pg_temp.check(pg_temp.denied($q$insert into league_templates (org_id, name, settings) values ('a0000000-0000-0000-0000-000000000001', 'x', '{}')$q$), 'settings are only copied, never sent');
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000d');
select pg_temp.check((select count(*) = 0 from league_templates), 'another organization''s templates are hidden');
select pg_temp.act('anon');
select pg_temp.check(pg_temp.denied($q$select count(*) from league_templates$q$) and (select count(*) = 0 from seasons where is_template), 'the public sees neither kind');
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
-- One made from nothing, then changed: only what's sent, and only what a league keeps
select put_league_template('a0000000-0000-0000-0000-000000000001', null, ' Fresh ', '{"sport":"basketball","is_main":true}');
select put_league_template('a0000000-0000-0000-0000-000000000001', (select id from league_templates where name = 'Fresh'), null, '{"has_refs":false,"scorecard_lead":5,"scorecard_remind":36}',
  array['50000000-0000-0000-0000-000000000001']::uuid[]);
select pg_temp.check((select settings = '{"sport":"basketball","has_refs":false,"scorecard_lead":5,"scorecard_remind":36}' and cardinality(venues) = 1 from league_templates where name = 'Fresh'),
  'a fresh template, changed bit by bit');
select create_league_from('a0000000-0000-0000-0000-000000000001', 'No refs', 'no-refs', (select id from league_templates where name = 'Fresh'));
select pg_temp.check((select not has_refs and sport = 'basketball' and scorecard_lead = 5 and scorecard_remind = 36 and score_entry = '{captains}' and not is_main from leagues where slug = 'no-refs'),
  'a league made from it has its settings, and the defaults for the rest');
select pg_temp.check((select count(*) = 1 from league_venues v join leagues l on l.id = v.league_id where l.slug = 'no-refs'), 'and its venues');
update venues set hidden = true where id = '50000000-0000-0000-0000-000000000001';
select create_league_from('a0000000-0000-0000-0000-000000000001', 'Later', 'later', (select id from league_templates where name = 'Fresh'));
select pg_temp.check((select count(*) = 0 from league_venues v join leagues l on l.id = v.league_id where l.slug = 'later'), 'but not one hidden since');
select pg_temp.check(pg_temp.denied($q$select put_league_template('a0000000-0000-0000-0000-000000000002', null, 'Theirs')$q$), 'not in another organization');
delete from league_templates;
select pg_temp.check((select count(*) = 0 from league_templates), 'an organization admin deletes one');
rollback;
