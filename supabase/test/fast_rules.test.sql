-- The once-per-query lists (visible_seasons, visible_events, staff_orgs, admin_leagues) say exactly what the one-at-a-time checks say, for
-- everyone, in every mix of private and public. Everything is rolled back at the end. Made-up names only.
begin;

create function pg_temp.act(p_role text, p_sub uuid default null) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_strip_nulls(json_build_object('role', p_role, 'sub', p_sub,
    'email', (select email from auth.users where id = p_sub)))::text, true);
  execute format('set local role %I', p_role);
end;
$$;

insert into auth.users (id, email, last_sign_in_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner1@example.com', now()),
  ('00000000-0000-0000-0000-0000000000a2', 'owner2@example.com', now()),
  ('00000000-0000-0000-0000-0000000000a3', 'leagueadmin@example.com', now()),
  ('00000000-0000-0000-0000-0000000000a4', 'stranger@example.com', now()),
  ('00000000-0000-0000-0000-0000000000a5', 'siteadmin@example.com', now());
insert into site_admins (email, from_settings) values ('siteadmin@example.com', true);

select pg_temp.act('service_role');
select create_organization('One', 'one-org', '00000000-0000-0000-0000-0000000000a1', 'x');
select create_organization('Two', 'two-org', '00000000-0000-0000-0000-0000000000a2', 'x');
update organizations set multiple_leagues = true;
select create_league(id, 'Second', 'second') from organizations;
select create_season(l.id, 'S' || n, 's' || n, '2026-09-01', null) from leagues l, generate_series(1, 2) n;
reset role;
insert into league_admins (league_id, user_id, role)
  select l.id, '00000000-0000-0000-0000-0000000000a3', 'admin' from leagues l join organizations o on o.id = l.org_id
  where o.slug = 'one-org' and l.slug = 'second';
insert into events (league_id, name, kind) select id, 'No season', 'tournament' from leagues;
insert into teams (season_id, name) select e.season_id, 'T' || n from events e, generate_series(1, 2) n where e.season_id is not null;
insert into players (org_id, slug, first_name, last_name) select o.id, 'p' || n, 'Player', n::text from organizations o, generate_series(1, 3) n;
insert into player_contacts (player_id, email) select id, 'p' || left(id::text, 8) || '@example.com' from players;
insert into team_players (team_id, season_id, player_id)
  select t.id, t.season_id, p.id from teams t join seasons s on s.id = t.season_id join leagues l on l.id = s.league_id
    join players p on p.org_id = l.org_id where t.name = 'T1';
insert into matches (event_id) select id from events;
insert into match_sets select id, 1, 25, 20 from matches;

insert into event_days (event_id, plays_on) select id, '2026-09-08' from events on conflict do nothing;
insert into event_slots (event_id, starts_at) select id, '18:30' from events;
insert into player_field_values (player_id, org_id, values) select id, org_id, '{}' from players;

create temp table seen (what text, right_ bigint, got bigint);
grant all on seen to public;
do $$
declare
  mix int; who record; bad text; n int := 0;
begin
  for mix in 0..15 loop
    reset role;
    -- Every mix of: organization one private, its second league private, every S1 private, league-wide privacy in the other one
    update organizations set is_private = (mix & 1) > 0 where slug = 'one-org';
    update organizations set is_private = false where slug = 'two-org';
    update leagues set is_private = (mix & 2) > 0 where slug = 'second';
    update leagues set is_private = (mix & 8) > 0 where slug <> 'second';
    update seasons set is_private = (mix & 4) > 0 and slug = 's1';
    for who in select * from (values ('anon', null), ('authenticated', 'a1'), ('authenticated', 'a2'), ('authenticated', 'a3'),
        ('authenticated', 'a4'), ('authenticated', 'a5')) v (role, u) loop
      reset role;
      delete from seen;
      perform pg_temp.act(who.role, ('00000000-0000-0000-0000-0000000000' || who.u)::uuid);
      -- What the rules now let this person read
      insert into seen (what, got) values
        ('matches', (select count(*) from matches)), ('match_sets', (select count(*) from match_sets)),
        ('teams', (select count(*) from teams)), ('team_players', (select count(*) from team_players)),
        ('event_days', (select count(*) from event_days)), ('event_slots', (select count(*) from event_slots)),
        ('player_field_values', (select count(*) from player_field_values)), ('players', (select count(*) from players)),
        ('player_contacts', (select count(*) from player_contacts));
      reset role; -- the claims stay, so the checks below still ask about this person, over every row
      update seen set right_ = case what
        when 'matches' then (select count(*) from matches where private.event_visible(event_id))
        when 'match_sets' then (select count(*) from match_sets where private.event_visible(private.match_event(match_id)))
        when 'teams' then (select count(*) from teams where private.season_visible(season_id))
        when 'team_players' then (select count(*) from team_players where private.season_visible(season_id))
        when 'event_days' then (select count(*) from event_days where private.event_visible(event_id))
        when 'event_slots' then (select count(*) from event_slots where private.event_visible(event_id))
        when 'player_field_values' then (select count(*) from player_field_values where private.is_org_staff(org_id))
        when 'players' then (select count(*) from players where private.is_org_staff(org_id))
        else (select count(*) from player_contacts where private.is_org_staff(private.player_org(player_id))) end;
      select string_agg(what || ' ' || got || ' not ' || right_, ', ') into bad from seen where got <> right_;
      select concat_ws(', ', bad,
        case when exists (select id from seasons where private.season_visible(id) is distinct from (id in (select private.visible_seasons())))
          then 'visible_seasons' end,
        case when exists (select id from events where private.event_visible(id) is distinct from (id in (select private.visible_events())))
          then 'visible_events' end,
        case when exists (select id from organizations where private.is_org_staff(id) is distinct from (id in (select private.staff_orgs())))
          then 'staff_orgs' end,
        case when exists (select id from leagues where private.is_league_admin(id) is distinct from (id in (select private.admin_leagues())))
          then 'admin_leagues' end) into bad;
      if bad <> '' then raise exception 'mix %, % %: %', mix, who.role, who.u, bad; end if;
      n := n + 1;
      -- The test would prove nothing if nobody were ever refused
      if who.role = 'anon' and exists (select 1 from seen where what in ('players', 'player_contacts', 'player_field_values') and got > 0) then
        raise exception 'a visitor sees players';
      end if;
      if who.role = 'anon' and mix = 15 and exists (select 1 from seen where got > 0) then raise exception 'a visitor sees private games'; end if;
      if who.u = 'a5' and exists (select 1 from seen where got = 0) then raise exception 'a table has no rows to test with'; end if;
      if who.role = 'anon' and mix = 0 and not exists (select 1 from seen where what = 'matches' and got > 0) then
        raise exception 'a visitor sees no public games';
      end if;
    end loop;
  end loop;
  if n <> 96 then raise exception 'only % checks ran', n; end if;
end;
$$;
reset role;

-- A helper the rules call that's written in sql is planned again for every row (20261228250000_fast_rules.sql)
do $$
declare slow text;
begin
  select string_agg(distinct p.proname, ', ') into slow
  from pg_proc p join pg_language l on l.oid = p.prolang join pg_policies y on concat(y.qual, y.with_check) like '%private.' || p.proname || '(%'
  where p.pronamespace = 'private'::regnamespace and l.lanname = 'sql';
  if slow is not null then raise exception 'Write these in plpgsql, not sql: %', slow; end if;
end;
$$;

rollback;
