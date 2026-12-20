-- Organizations: a level above leagues (see docs/organizations.md).
--   organization ─ org_admins, org_invites
--                ─ players (+ contacts, conflicts) and officials: they belong to the organization now
--                ─ leagues (one is the main league) ─ seasons ...
-- Every existing league becomes the main league of an organization with the same address and name.

create type contact_rule as enum ('either', 'email', 'phone', 'both');

create table organizations (
  id uuid primary key default gen_random_uuid(),
  slug citext not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (length(trim(name)) > 0),
  is_private boolean not null default false,
  -- Off: the organization has exactly one league (its main league). On: more can be added.
  multiple_leagues boolean not null default false,
  -- What a player needs on file: either a phone or an email, only one of them, or both
  contact_rule contact_rule not null default 'either',
  -- The creator confirmed that people RecGames texts for this organization agreed to it
  sms_consent_at timestamptz,
  sms_consent_by text,
  created_at timestamptz not null default now()
);

create table org_admins (
  org_id uuid not null references organizations on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role admin_role not null default 'admin',
  primary key (org_id, user_id)
);
create index on org_admins (user_id);

create table org_invites (
  org_id uuid not null references organizations on delete cascade,
  email citext not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role admin_role not null default 'admin',
  invited_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  primary key (org_id, email)
);
create index on org_invites (invited_by);

alter table organizations enable row level security;
alter table org_admins enable row level security;
alter table org_invites enable row level security;

-- ---------------------------------------------------------------------------
-- Leagues move under organizations. Backfill: one organization per league, that league is its main one,
-- its owners become the organization's owners.
-- ---------------------------------------------------------------------------
alter table leagues add column org_id uuid references organizations on delete cascade, add column is_main boolean not null default false;

-- The texting acknowledgement names the account by id, not by email (organizations and leagues are publicly readable)
update leagues l set sms_consent_by = u.id::text from auth.users u where lower(u.email) = lower(l.sms_consent_by);
update leagues set sms_consent_by = null where sms_consent_by like '%@%';
insert into organizations (slug, name, is_private, sms_consent_at, sms_consent_by, created_at)
  select slug, name, is_private, sms_consent_at, sms_consent_by, created_at from leagues;
update leagues l set org_id = o.id, is_main = true from organizations o where o.slug = l.slug;
insert into org_admins (org_id, user_id, role)
  select l.org_id, a.user_id, 'owner' from league_admins a join leagues l on l.id = a.league_id where a.role = 'owner';

alter table leagues alter column org_id set not null;
alter table leagues drop constraint leagues_slug_key;
alter table leagues add constraint leagues_org_slug unique (org_id, slug);
create unique index leagues_one_main on leagues (org_id) where is_main;

-- ---------------------------------------------------------------------------
-- Players, contacts, conflicts and officials move from league_id to org_id
-- ---------------------------------------------------------------------------
drop policy "read" on players;
drop policy "admin insert" on players;
drop policy "admin update" on players;
drop policy "admin delete" on players;
drop policy "admin all" on player_contacts;
drop policy "admin all" on player_conflicts;
drop policy "read" on officials;
drop policy "admin insert" on officials;
drop policy "admin update" on officials;
drop policy "admin delete" on officials;

alter table players add column org_id uuid references organizations on delete cascade;
alter table player_conflicts add column org_id uuid references organizations on delete cascade;
alter table officials add column org_id uuid references organizations on delete cascade;
alter table player_contacts add column org_id uuid references organizations on delete cascade;
update players x set org_id = l.org_id from leagues l where l.id = x.league_id;
update player_conflicts x set org_id = l.org_id from leagues l where l.id = x.league_id;
update officials x set org_id = l.org_id from leagues l where l.id = x.league_id;
update player_contacts x set org_id = l.org_id from leagues l where l.id = x.league_id;
alter table players alter column org_id set not null;
alter table player_conflicts alter column org_id set not null;
alter table officials alter column org_id set not null;
alter table player_contacts alter column org_id set not null;

-- cascade drops the (id, league_id) foreign keys of conflicts and officials, and the league keys and indexes
alter table players drop column league_id cascade;
alter table player_conflicts drop column league_id cascade;
alter table officials drop column league_id cascade;
alter table player_contacts drop column league_id cascade;

alter table players add unique (org_id, slug), add unique (id, org_id);
alter table player_conflicts
  add foreign key (player_a, org_id) references players (id, org_id) on delete cascade,
  add foreign key (player_b, org_id) references players (id, org_id) on delete cascade;
alter table officials add foreign key (player_id, org_id) references players (id, org_id) on delete cascade;
create index on player_conflicts (org_id);
create index on officials (org_id);
-- One email per player per organization (the actions check it too; this makes a race impossible)
alter table player_contacts add unique (org_id, email);

drop trigger contact_league on player_contacts;
drop function private.contact_league();
create function private.contact_org() returns trigger language plpgsql security definer set search_path = public, private as $$
begin
  new.org_id := (select org_id from players where id = new.player_id);
  return new;
end;
$$;
create trigger contact_org before insert or update of player_id on player_contacts
  for each row execute function private.contact_org();

-- ---------------------------------------------------------------------------
-- Access helpers
-- ---------------------------------------------------------------------------
create function private.is_org_admin(p_org uuid) returns boolean
language sql stable security definer set search_path = public, private as $$
  select exists (select 1 from org_admins where org_id = p_org and user_id = (select auth.uid())) or private.is_site_admin();
$$;

create function private.is_org_owner(p_org uuid) returns boolean
language sql stable security definer set search_path = public, private as $$
  select exists (select 1 from org_admins where org_id = p_org and user_id = (select auth.uid()) and role = 'owner') or private.is_site_admin();
$$;

-- An org admin, or an admin of any league in the organization (they build rosters from its players)
create function private.is_org_staff(p_org uuid) returns boolean
language sql stable security definer set search_path = public, private as $$
  select private.is_org_admin(p_org)
      or exists (
        select 1 from league_admins a join leagues l on l.id = a.league_id
        where l.org_id = p_org and a.user_id = (select auth.uid())
      );
$$;

-- Public unless private; admins of the organization or of any of its leagues see it
create function private.org_visible(p_org uuid) returns boolean
language sql stable security definer set search_path = public, private as $$
  select exists (select 1 from organizations o where o.id = p_org and (not o.is_private or private.is_org_staff(o.id)));
$$;

create function private.league_org(p_league uuid) returns uuid
language sql stable security definer set search_path = public, private as $$
  select org_id from leagues where id = p_league;
$$;

create function private.player_org(p_player uuid) returns uuid
language sql stable security definer set search_path = public, private as $$
  select org_id from players where id = p_player;
$$;

-- An org admin of the league's organization is an admin (and owner) of the league
create or replace function private.is_league_admin(p_league uuid) returns boolean
language sql stable security definer set search_path = public, private as $$
  select exists (select 1 from league_admins where league_id = p_league and user_id = (select auth.uid()))
      or exists (select 1 from leagues l join org_admins a on a.org_id = l.org_id where l.id = p_league and a.user_id = (select auth.uid()))
      or private.is_site_admin();
$$;

create or replace function private.is_league_owner(p_league uuid) returns boolean
language sql stable security definer set search_path = public, private as $$
  select exists (select 1 from league_admins where league_id = p_league and user_id = (select auth.uid()) and role = 'owner')
      or exists (select 1 from leagues l join org_admins a on a.org_id = l.org_id where l.id = p_league and a.user_id = (select auth.uid()))
      or private.is_site_admin();
$$;

create or replace function private.league_visible(p_league uuid) returns boolean
language sql stable security definer set search_path = public, private as $$
  select exists (
    select 1 from leagues l
    where l.id = p_league and private.org_visible(l.org_id) and (not l.is_private or private.is_league_admin(l.id))
  );
$$;

create or replace function private.season_visible(p_season uuid) returns boolean
language sql stable security definer set search_path = public, private as $$
  select exists (
    select 1 from seasons s join leagues l on l.id = s.league_id
    where s.id = p_season and private.org_visible(l.org_id)
      and ((not s.is_private and not l.is_private) or private.is_league_admin(s.league_id))
  );
$$;

drop function private.player_league(uuid);

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
-- Organizations are created by a server action (secret key), which also adds the first owner
create policy "read" on organizations for select using (private.org_visible(id));
create policy "admin update" on organizations for update using (private.is_org_admin(id)) with check (private.is_org_admin(id));
-- Only the editable columns change through the API (the texting acknowledgement and the address never do)
revoke update on organizations from anon, authenticated;
grant update (name, is_private, multiple_leagues, contact_rule) on organizations to authenticated;
-- League admins change settings only: never the organization, the main flag, the address or the texting acknowledgement
revoke update on leagues from anon, authenticated;
grant update (name, homepage_url, is_private, sport, timezone, scorecard_mode, tiebreakers, set_format, sets_per_match)
  on leagues to authenticated;
create policy "admin read" on org_admins for select using (private.is_org_admin(org_id));
create policy "admin read" on org_invites for select using (private.is_org_admin(org_id));

drop policy "read" on leagues;
create policy "read" on leagues for select
  using (private.org_visible(org_id) and (not is_private or private.is_league_admin(id)));

-- A player row is public only through a visible season's roster; staff of the organization read all of its players
create policy "read" on players for select using (
  private.is_org_staff(org_id)
  or exists (select 1 from team_players tp where tp.player_id = players.id and private.season_visible(tp.season_id))
);
create policy "admin insert" on players for insert with check (private.is_org_staff(org_id));
create policy "admin update" on players for update using (private.is_org_staff(org_id)) with check (private.is_org_staff(org_id));
create policy "admin delete" on players for delete using (private.is_org_staff(org_id));

-- Contact info and conflict rules: admins only, never public
create policy "admin all" on player_contacts for all
  using (private.is_org_staff(private.player_org(player_id))) with check (private.is_org_staff(private.player_org(player_id)));
create policy "admin all" on player_conflicts for all using (private.is_org_staff(org_id)) with check (private.is_org_staff(org_id));

create policy "read" on officials for select using (private.org_visible(org_id));
create policy "admin insert" on officials for insert with check (private.is_org_staff(org_id));
create policy "admin update" on officials for update using (private.is_org_staff(org_id)) with check (private.is_org_staff(org_id));
create policy "admin delete" on officials for delete using (private.is_org_staff(org_id));

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------
-- A season address can't be the address of another league in the organization when the season is the main league's
-- (/<org>/<x> is either the main league's season x or the league x)
create function private.address_clash(p_org uuid, p_league uuid, p_slug text) returns boolean
language sql stable security definer set search_path = public, private as $$
  select exists (select 1 from leagues m where m.id = p_league and m.is_main)
     and exists (select 1 from leagues o where o.org_id = p_org and not o.is_main and o.slug = p_slug);
$$;

create or replace function public.create_season(p_league uuid, p_name text, p_slug text, p_starts_on date, p_ends_on date) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare
  sid uuid;
  org uuid;
begin
  if not (private.is_league_admin(p_league) or private.is_service_role()) then
    raise exception 'Only league admins can create seasons' using errcode = '42501';
  end if;
  if p_name is null or length(trim(p_name)) = 0 then raise exception 'Give the season a name' using errcode = '22023'; end if;
  if p_slug is null or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception 'The season address can only use lowercase letters, numbers and dashes' using errcode = '22023';
  end if;
  if p_starts_on is not null and p_ends_on is not null and p_ends_on < p_starts_on then
    raise exception 'The season can''t end before it starts' using errcode = '22023';
  end if;
  select org_id into org from leagues where id = p_league;
  if org is null then raise exception 'No such league' using errcode = 'P0002'; end if;
  if exists (select 1 from seasons where league_id = p_league and slug = p_slug) then
    raise exception 'This league already has a season at that address' using errcode = '23505';
  end if;
  if private.address_clash(org, p_league, p_slug) then
    raise exception 'Another league in this organization already uses that address' using errcode = '23505';
  end if;
  insert into seasons (league_id, slug, name, starts_on, ends_on) values (p_league, p_slug, trim(p_name), p_starts_on, p_ends_on)
    returning id into sid;
  insert into events (league_id, season_id, kind, name) values (p_league, sid, 'season', trim(p_name));
  return sid;
end;
$$;

-- create_league: another league in an organization that allows several. Not the main one.
create function public.create_league(p_org uuid, p_name text, p_slug text) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare
  lid uuid;
begin
  if not (private.is_org_admin(p_org) or private.is_service_role()) then
    raise exception 'Only organization admins can create leagues' using errcode = '42501';
  end if;
  if not exists (select 1 from organizations where id = p_org and multiple_leagues) then
    raise exception 'Turn on multiple leagues in the organization settings first' using errcode = '22023';
  end if;
  if p_name is null or length(trim(p_name)) = 0 then raise exception 'Give the league a name' using errcode = '22023'; end if;
  if p_slug is null or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception 'The league address can only use lowercase letters, numbers and dashes' using errcode = '22023';
  end if;
  if exists (select 1 from leagues where org_id = p_org and slug = p_slug) then
    raise exception 'This organization already has a league at that address' using errcode = '23505';
  end if;
  if exists (select 1 from seasons s join leagues m on m.id = s.league_id where m.org_id = p_org and m.is_main and s.slug = p_slug) then
    raise exception 'A season of the main league already uses that address' using errcode = '23505';
  end if;
  insert into leagues (org_id, slug, name) values (p_org, p_slug, trim(p_name)) returning id into lid;
  return lid;
end;
$$;

-- create_organization: the organization, its main league and its first owner, together. Server only (secret key).
create function public.create_organization(p_name text, p_slug text, p_owner uuid, p_consent_by text) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare
  oid uuid;
begin
  if not private.is_service_role() then raise exception 'Organizations are created by the server' using errcode = '42501'; end if;
  if p_name is null or length(trim(p_name)) = 0 then raise exception 'Give the organization a name' using errcode = '22023'; end if;
  if p_slug is null or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception 'The address can only use lowercase letters, numbers and dashes' using errcode = '22023';
  end if;
  insert into organizations (slug, name, sms_consent_at, sms_consent_by) values (p_slug, trim(p_name), now(), p_consent_by)
    returning id into oid;
  insert into leagues (org_id, slug, name, is_main, sms_consent_at, sms_consent_by)
    values (oid, p_slug, trim(p_name), true, now(), p_consent_by);
  insert into org_admins (org_id, user_id, role) values (oid, p_owner, 'owner');
  return oid;
end;
$$;

-- import_teams: players now belong to the season's organization
create or replace function public.import_teams(p_season uuid, p_teams jsonb) returns int
language plpgsql security definer set search_path = public, private as $$
declare
  lg uuid;
  org uuid;
  t jsonb;
  p jsonb;
  tid uuid;
  did uuid;
  pid uuid;
  base text;
  s text;
  n int;
  total int := 0;
  tname text;
  pname text;
  em text;
begin
  select s2.league_id, l.org_id into lg, org from seasons s2 join leagues l on l.id = s2.league_id where s2.id = p_season;
  if lg is null then raise exception 'No such season' using errcode = 'P0002'; end if;
  if not (private.is_league_admin(lg) or private.is_service_role()) then
    raise exception 'Only league admins can import teams' using errcode = '42501';
  end if;
  if jsonb_typeof(p_teams) is distinct from 'array' then raise exception 'No teams to import' using errcode = '22023'; end if;

  for t in select * from jsonb_array_elements(p_teams) loop
    tname := trim(coalesce(t ->> 'name', ''));
    if tname = '' then raise exception 'A team has no name' using errcode = '22023'; end if;
    did := null;
    if coalesce(trim(t ->> 'division'), '') <> '' then
      select id into did from divisions where season_id = p_season and lower(name) = lower(trim(t ->> 'division'));
      if did is null then
        insert into divisions (season_id, name, sort_order)
          values (p_season, trim(t ->> 'division'), (select coalesce(max(sort_order), 0) + 1 from divisions where season_id = p_season))
          returning id into did;
      end if;
    end if;
    select id into tid from teams where season_id = p_season and lower(name) = lower(tname);
    if tid is null then
      insert into teams (season_id, division_id, name, sort_order)
        values (p_season, did, tname, (select coalesce(max(sort_order), 0) + 1 from teams where season_id = p_season))
        returning id into tid;
    elsif did is not null then
      update teams set division_id = did where id = tid;
    end if;

    for p in select * from jsonb_array_elements(coalesce(t -> 'players', '[]')) loop
      pid := nullif(p ->> 'player_id', '')::uuid;
      em := nullif(lower(trim(coalesce(p ->> 'email', ''))), '');
      if pid is not null then
        if not exists (select 1 from players where id = pid and org_id = org) then
          raise exception 'A player in the import isn''t in this organization' using errcode = '23503';
        end if;
      else
        if coalesce(trim(p ->> 'first_name'), '') = '' then raise exception 'A player on % has no name', tname using errcode = '22023'; end if;
        if em is not null and exists (select 1 from player_contacts where org_id = org and email = em) then
          raise exception 'The email % already belongs to a player in this organization', em using errcode = '23505';
        end if;
        base := trim(both '-' from regexp_replace(lower(trim(coalesce(p ->> 'first_name', '') || ' ' || coalesce(p ->> 'last_name', ''))), '[^a-z0-9]+', '-', 'g'));
        if base = '' then base := 'player'; end if;
        s := base; n := 1;
        while exists (select 1 from players where org_id = org and slug = s) loop n := n + 1; s := base || '-' || n; end loop;
        insert into players (org_id, slug, first_name, last_name)
          values (org, s, trim(p ->> 'first_name'), trim(coalesce(p ->> 'last_name', ''))) returning id into pid;
        if em is not null or nullif(p ->> 'phone', '') is not null then
          insert into player_contacts (player_id, phone, email) values (pid, nullif(p ->> 'phone', ''), em);
        end if;
      end if;
      if exists (select 1 from team_players where season_id = p_season and player_id = pid and team_id <> tid) then
        select first_name || ' ' || last_name into pname from players where id = pid;
        raise exception '% is already on another team this season', trim(pname) using errcode = '23505';
      end if;
      insert into team_players (team_id, season_id, player_id, is_captain)
        values (tid, p_season, pid, coalesce((p ->> 'captain')::boolean, false))
        on conflict (team_id, player_id) do update set is_captain = excluded.is_captain or team_players.is_captain;
      total := total + 1;
    end loop;
  end loop;
  return total;
end;
$$;

revoke all on function public.create_league(uuid, text, text) from public, anon;
revoke all on function public.create_organization(text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.create_league(uuid, text, text) to authenticated, service_role;
grant execute on function public.create_organization(text, text, uuid, text) to service_role;
