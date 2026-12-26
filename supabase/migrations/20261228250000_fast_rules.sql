-- The privacy rules' helper functions, word for word the same, but in plpgsql. Written in sql, every one that calls another was planned
-- again for each row it checked: a visitor's read of one season's games took about 187 ms on the live site, against 0.4 ms without the
-- rules. plpgsql keeps its plans for the connection. Any new helper the rules call belongs in plpgsql too.

create or replace function private.is_site_admin() returns boolean
language plpgsql stable security definer set search_path = public, private as $$
begin
  return (
    select exists (
      select 1 from site_admins
      where email = lower(auth.jwt() ->> 'email')
        -- an unconfirmed address could belong to anyone who typed it at sign-up
        and exists (select 1 from auth.users u where u.id = (select auth.uid()) and u.email_confirmed_at is not null)
        and (
          from_settings
          or (phone is not null
              and exists (
                select 1 from auth.users u
                join site_admin_codes c on c.user_id = u.id
                where u.id = (select auth.uid())
                  and u.last_sign_in_at > now() - interval '24 hours'
                  and c.used_at >= u.last_sign_in_at
              ))
        )
    )
  );
end;
$$;

create or replace function private.is_org_admin(p_org uuid) returns boolean
language plpgsql stable security definer set search_path = public, private as $$
begin
  return (
    select exists (select 1 from org_admins where org_id = p_org and user_id = (select auth.uid())) or private.is_site_admin()
  );
end;
$$;

create or replace function private.is_org_staff(p_org uuid) returns boolean
language plpgsql stable security definer set search_path = public, private as $$
begin
  return (
    select private.is_org_admin(p_org)
        or exists (
          select 1 from league_admins a join leagues l on l.id = a.league_id
          where l.org_id = p_org and a.user_id = (select auth.uid())
        )
  );
end;
$$;

create or replace function private.is_league_admin(p_league uuid) returns boolean
language plpgsql stable security definer set search_path = public, private as $$
begin
  return (
    select exists (select 1 from league_admins where league_id = p_league and user_id = (select auth.uid()))
        or exists (
          select 1 from leagues l join org_admins a on a.org_id = l.org_id where l.id = p_league and a.user_id = (select auth.uid())
        )
        or private.is_site_admin()
  );
end;
$$;

create or replace function private.org_visible(p_org uuid) returns boolean
language plpgsql stable security definer set search_path = public, private as $$
begin
  return (
    select exists (select 1 from organizations o where o.id = p_org and (not o.is_private or private.is_org_staff(o.id)))
  );
end;
$$;

create or replace function private.league_visible(p_league uuid) returns boolean
language plpgsql stable security definer set search_path = public, private as $$
begin
  return (
    select exists (
      select 1 from leagues l
      where l.id = p_league and private.org_visible(l.org_id) and (not l.is_private or private.is_league_admin(l.id))
    )
  );
end;
$$;

create or replace function private.season_visible(p_season uuid) returns boolean
language plpgsql stable security definer set search_path = public, private as $$
begin
  return (
    select exists (
      select 1 from seasons s join leagues l on l.id = s.league_id
      where s.id = p_season and private.org_visible(l.org_id)
        and ((not s.is_private and not l.is_private) or private.is_league_admin(s.league_id))
    )
  );
end;
$$;

create or replace function private.event_visible(p_event uuid) returns boolean
language plpgsql stable security definer set search_path = public, private as $$
begin
  return (
    select exists (
      select 1 from events e
      where e.id = p_event
        and (case when e.season_id is null then league_visible(e.league_id) else season_visible(e.season_id) end)
    )
  );
end;
$$;

create or replace function private.event_league(p_event uuid) returns uuid
language plpgsql stable security definer set search_path = public, private as $$
begin
  return (
    select league_id from events where id = p_event
  );
end;
$$;

create or replace function private.season_league(p_season uuid) returns uuid
language plpgsql stable security definer set search_path = public, private as $$
begin
  return (
    select league_id from seasons where id = p_season
  );
end;
$$;

create or replace function private.match_event(p_match uuid) returns uuid
language plpgsql stable security definer set search_path = public, private as $$
begin
  return (
    select event_id from matches where id = p_match
  );
end;
$$;

create or replace function private.league_org(p_league uuid) returns uuid
language plpgsql stable security definer set search_path = public, private as $$
begin
  return (
    select org_id from leagues where id = p_league
  );
end;
$$;

create or replace function private.venue_org(p_venue uuid) returns uuid
language plpgsql stable security definer set search_path = public, private as $$
begin
  return (
    select org_id from venues where id = p_venue
  );
end;
$$;

create or replace function private.court_org(p_court uuid) returns uuid
language plpgsql stable security definer set search_path = public, private as $$
begin
  return (
    select v.org_id from courts c join venues v on v.id = c.venue_id where c.id = p_court
  );
end;
$$;

create or replace function private.player_org(p_player uuid) returns uuid
language plpgsql stable security definer set search_path = public, private as $$
begin
  return (
    select org_id from players where id = p_player
  );
end;
$$;

-- Listing pg_timezone_names reads every time zone file on the server, about 180 ms, on each visit to an admin dashboard.
-- leagues_timezone_real (20261228240000) already keeps out a zone Postgres doesn't know.
create or replace function public.auto_archive_seasons(p_league uuid) returns int
language plpgsql security definer set search_path = public, private as $$
declare
  n int;
begin
  if not (private.is_league_admin(p_league) or private.is_service_role()) then
    raise exception 'Only league admins can do that' using errcode = '42501';
  end if;
  update seasons s set archived_at = now()
  from leagues l
  where l.id = p_league and s.league_id = l.id
    and s.archived_at is null and not s.keep_active
    and s.ends_on is not null
    and (s.ends_on + interval '1 month')::date < (now() at time zone l.timezone)::date;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Tables with many rows ask once per query which seasons, events or organizations this person may see, not once per row. These lists
-- must say the same as season_visible, event_visible, is_org_staff and is_league_admin: supabase/test/fast_rules.test.sql compares them.
-- shortcut: lists every public season on the site, a few ms at 5,000 of them; past that, look one up by the query's own season instead
create function private.staff_orgs() returns setof uuid
language plpgsql stable security definer set search_path = public, private as $$
begin
  if private.is_site_admin() then
    return query select o.id from organizations o;
  else
    return query
      select a.org_id from org_admins a where a.user_id = (select auth.uid())
      union
      select l.org_id from league_admins a join leagues l on l.id = a.league_id where a.user_id = (select auth.uid());
  end if;
end;
$$;

create function private.admin_leagues() returns setof uuid
language plpgsql stable security definer set search_path = public, private as $$
begin
  if private.is_site_admin() then
    return query select l.id from leagues l;
  else
    return query
      select a.league_id from league_admins a where a.user_id = (select auth.uid())
      union
      select l.id from org_admins a join leagues l on l.org_id = a.org_id where a.user_id = (select auth.uid());
  end if;
end;
$$;

create function private.visible_seasons() returns setof uuid
language plpgsql stable security definer set search_path = public, private as $$
begin
  return query
    select s.id
    from seasons s join leagues l on l.id = s.league_id join organizations o on o.id = l.org_id
    where (not o.is_private or o.id in (select private.staff_orgs()))
      and ((not s.is_private and not l.is_private) or l.id in (select private.admin_leagues()));
end;
$$;

create function private.visible_events() returns setof uuid
language plpgsql stable security definer set search_path = public, private as $$
begin
  return query
    select e.id from events e where e.season_id in (select private.visible_seasons())
    union all
    select e.id from events e where e.season_id is null and private.league_visible(e.league_id);
end;
$$;

-- The rules run as the visitor, so visitors need these; each only says what the person asking may already see
grant execute on function private.visible_seasons(), private.visible_events(), private.staff_orgs(), private.admin_leagues()
  to anon, authenticated, service_role;

alter policy read on matches using (event_id in (select private.visible_events()));
alter policy read on match_sets using (private.match_event(match_id) in (select private.visible_events()));
alter policy read on event_days using (event_id in (select private.visible_events()));
alter policy read on event_slots using (event_id in (select private.visible_events()));
alter policy read on teams using (season_id in (select private.visible_seasons()));
alter policy read on team_players using (season_id in (select private.visible_seasons()));
alter policy read on players using (org_id in (select private.staff_orgs()));
alter policy "admin all" on player_contacts using (private.player_org(player_id) in (select private.staff_orgs()));
alter policy "staff all" on player_field_values using (org_id in (select private.staff_orgs()));
