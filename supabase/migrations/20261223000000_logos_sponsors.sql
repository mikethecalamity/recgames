-- Logos and sponsors (copied from RecDraft), at three levels: organization -> league -> season.
-- A null logo_path means "same as the level above". Files are in the public player-photos bucket under
-- <org id>/logo-*.png and <org id>/sponsor-*.png. The checks matter: the server deletes unused files by path.
alter table organizations add column logo_path text
  check (logo_path ~ ('^' || id::text || '/logo-[0-9a-f]{8}\.png$'));
alter table leagues add column logo_path text
  check (logo_path ~ ('^' || org_id::text || '/logo-[0-9a-f]{8}\.png$'));
alter table seasons add column logo_path text
  check (logo_path ~ '^[0-9a-f-]{36}/logo-[0-9a-f]{8}\.png$');
-- A season has no org_id for the check to use, so a trigger ties its logo to its own organization's folder
create function private.season_logo_folder() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  if not exists (select 1 from leagues l where l.id = new.league_id and starts_with(new.logo_path, l.org_id::text || '/')) then
    raise exception 'A logo must be in the organization''s own folder' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger season_logo_folder before insert or update of logo_path, league_id on seasons
  for each row when (new.logo_path is not null) execute function private.season_logo_folder();
-- How a season's sponsors combine with the league's:
--   none = no sponsors, league = the league's, add = the league's then the season's own, own = only the season's own
alter table seasons add column sponsors_mode text not null default 'league'
  check (sponsors_mode in ('none', 'league', 'add', 'own'));

-- Added to the column grants from the organizations and season archive migrations
grant update (logo_path) on organizations to authenticated;
grant update (logo_path) on leagues to authenticated;
grant update (logo_path, sponsors_mode) on seasons to authenticated;

alter table leagues add unique (id, org_id);
alter table seasons add unique (id, league_id);

-- league_id and season_id null: the organization's list. season_id null: a league's list. Otherwise a season's own.
create table sponsors (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations on delete cascade,
  league_id uuid,
  season_id uuid,
  name text not null check (length(trim(name)) between 1 and 100),
  -- Rendered as a link on public pages: web addresses only
  link_url text check (link_url ~* '^https?://'),
  logo_path text not null check (logo_path ~ ('^' || org_id::text || '/sponsor-[0-9a-f]{8}\.png$')),
  tile text not null default 'light' check (tile in ('light', 'dark')),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  check (season_id is null or league_id is not null),
  foreign key (league_id, org_id) references leagues (id, org_id) on delete cascade,
  foreign key (season_id, league_id) references seasons (id, league_id) on delete cascade
);
create index on sponsors (org_id, season_id, sort_order);
create index on sponsors (league_id);
create index on sponsors (season_id);
create index on sponsors (logo_path);
alter table sponsors enable row level security;

create policy "read" on sponsors for select using (
  case
    when season_id is not null then private.season_visible(season_id)
    when league_id is not null then private.league_visible(league_id)
    else private.org_visible(org_id)
  end
);
-- The organization's list is for org admins; a league's and its seasons' for that league's admins
create policy "admin write" on sponsors for all
  using (case when league_id is null then private.is_org_admin(org_id) else private.is_league_admin(league_id) end)
  with check (case when league_id is null then private.is_org_admin(org_id) else private.is_league_admin(league_id) end);
-- A sponsor never moves to another list or file
revoke update on sponsors from anon, authenticated;
grant update (name, link_url, tile, sort_order) on sponsors to authenticated;

-- Saves one list's order in one go. Runs as the caller, so row-level security decides what moves.
create function public.reorder_sponsors(p_ids uuid[], p_org uuid, p_league uuid, p_season uuid) returns void
language sql security invoker set search_path = public as $$
  update sponsors s set sort_order = o.n
  from unnest(p_ids) with ordinality as o(id, n)
  where s.id = o.id and s.org_id = p_org
    and s.league_id is not distinct from p_league and s.season_id is not distinct from p_season;
$$;
revoke all on function public.reorder_sponsors(uuid[], uuid, uuid, uuid) from public, anon;
grant execute on function public.reorder_sponsors(uuid[], uuid, uuid, uuid) to authenticated, service_role;

-- Archived seasons keep the sponsors they had: a season showing the league's list gets its own copy of it when it's
-- archived. The league's list is its own when the organization runs several leagues and it has one, else the
-- organization's (as src/lib/sponsors.ts shows it).
create function private.freeze_season_sponsors(p_season uuid) returns void
language plpgsql security definer set search_path = public, private as $$
declare
  s seasons;
  org organizations;
  src uuid; -- the league whose list is shown; null = the organization's
begin
  select * into s from seasons where id = p_season;
  if not found or s.sponsors_mode not in ('league', 'add') then return; end if;
  select o.* into org from organizations o join leagues l on l.org_id = o.id where l.id = s.league_id;
  if org.multiple_leagues and exists (select 1 from sponsors where league_id = s.league_id and season_id is null) then
    src := s.league_id;
  end if;
  if s.sponsors_mode = 'league' then
    -- Its own list wasn't showing, so it isn't part of what this season had
    delete from sponsors where season_id = s.id;
  end if;
  -- The league's sponsors first (as they show today), then any of the season's own after them
  update sponsors set sort_order = sort_order + 100000 where season_id = s.id;
  insert into sponsors (org_id, league_id, season_id, name, link_url, logo_path, tile, sort_order, created_at)
  select org.id, s.league_id, s.id, l.name, l.link_url, l.logo_path, l.tile,
         row_number() over (order by l.sort_order, l.created_at), l.created_at
  from sponsors l
  where l.org_id = org.id and l.season_id is null and l.league_id is not distinct from src
    and not exists (
      select 1 from sponsors o
      where o.season_id = s.id and o.name = l.name and o.logo_path = l.logo_path and o.link_url is not distinct from l.link_url
    );
  update seasons set sponsors_mode = 'own' where id = s.id;
end;
$$;
revoke all on function private.freeze_season_sponsors(uuid) from public, anon, authenticated;

create function private.seasons_freeze_sponsors() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  if new.archived_at is not null and old.archived_at is null then
    perform private.freeze_season_sponsors(new.id);
  end if;
  return new;
end;
$$;
create trigger seasons_freeze_sponsors after update of archived_at on seasons
  for each row execute function private.seasons_freeze_sponsors();

-- Seasons already archived keep what they show today (there are no sponsors yet)
select private.freeze_season_sponsors(id) from seasons where archived_at is not null;
